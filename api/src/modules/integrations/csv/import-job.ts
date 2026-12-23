import { and, eq } from 'drizzle-orm';
import { csvMapping } from '../../../contracts/csv.ts';
import { queuePolicies } from '../../../lib/queue/policy.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import type { JobHandler } from '../../../worker/run-job.ts';
import { scheduleUnreviewed } from '../../automation/timer.ts';
import { normaliseEmail } from '../../contacts/index.ts';
import { ingestLeadTx, normalisePhone } from '../../leads/index.ts';
import { notes } from '../../leads/schema.ts';
import { projects } from '../../projects/schema.ts';
import { integrations } from '../hub/schema.ts';
import { applyCsvMapping } from './mapping.ts';
import { type CsvSummary, csvImports } from './schema.ts';

// Chunked resumable CSV import: reads headers + rows once, then processes BATCH_SIZE rows per
// transaction while advancing `cursor` and `summary` atomically. A crash rolls back only the
// current batch, so a retry resumes cleanly from `cursor`.
const BATCH_SIZE = 100;

function nextSummary(
  summary: CsvSummary,
  key: 'created' | 'merged' | 'skipped' | 'already',
  skip?: { row: number; reason: 'no_contact' },
): CsvSummary {
  const skips = [...(summary.skips ?? [])];
  if (skip && skips.length < 50) skips.push(skip);
  return { ...summary, skips, [key]: summary[key] + 1 };
}

async function markFailed(projectId: string, uploadId: string): Promise<void> {
  await withSystem(projectId, (tx) =>
    tx
      .update(csvImports)
      .set({ status: 'failed', error: 'import_failed', finishedAt: new Date() })
      .where(and(eq(csvImports.id, uploadId), eq(csvImports.status, 'running'))),
  );
}

export const csvImport: JobHandler<'csv.import'> = async (data, ctx) => {
  const mapping = csvMapping.safeParse(data.mapping);
  if (!mapping.success) {
    await markFailed(data.projectId, data.uploadId);
    throw new Error('bad_mapping');
  }

  try {
    // Load the immutable headers + rows once (avoids O(N^2) JSONB transfer per row).
    const payload = await withSystem(data.projectId, async (tx) => {
      const [row] = await tx
        .select({
          status: csvImports.status,
          headers: csvImports.headers,
          rows: csvImports.rows,
        })
        .from(csvImports)
        .where(eq(csvImports.id, data.uploadId));
      return row ?? null;
    });
    if (!payload || payload.status === 'done' || payload.status === 'failed') return;

    const totalRows = payload.rows.length;

    for (;;) {
      const receivedAt = new Date();
      const armed: { leadId: string }[] = [];
      const finished = await withSystem(data.projectId, async (tx) => {
        // Lock only the lightweight metadata columns (no `rows` JSONB).
        const [row] = await tx
          .select({
            id: csvImports.id,
            status: csvImports.status,
            cursor: csvImports.cursor,
            summary: csvImports.summary,
          })
          .from(csvImports)
          .where(eq(csvImports.id, data.uploadId))
          .for('update');
        if (!row || row.status === 'done' || row.status === 'failed') return true;

        const [project] = await tx
          .select({ city: projects.city })
          .from(projects)
          .where(eq(projects.id, data.projectId));

        let summary = row.summary;
        const start = row.cursor;
        const end = Math.min(start + BATCH_SIZE, totalRows);

        for (let index = start; index < end; index++) {
          const cells = payload.rows[index] ?? [];
          const answers: Record<string, string> = {};
          payload.headers.forEach((header, i) => {
            answers[header] = cells[i] ?? '';
          });
          const mapped = applyCsvMapping(answers, mapping.data, project?.city);
          const phone = normalisePhone(mapped.phone, project?.city);
          const email = normaliseEmail(mapped.email);
          if (!(phone?.valid || email)) {
            summary = nextSummary(summary, 'skipped', {
              row: index + 1,
              reason: 'no_contact',
            });
            continue;
          }

          const result = await ingestLeadTx(tx, {
            projectId: data.projectId,
            source: 'csv',
            externalId: `csv:${data.uploadId}:${index + 1}`,
            name: mapped.name,
            phone: mapped.phone,
            email: mapped.email,
            answers: mapped.custom,
            receivedAt: receivedAt.toISOString(),
          });
          if (result.created) armed.push({ leadId: result.leadId });
          if ((result.created || result.merged) && mapped.notes.length > 0) {
            await tx.insert(notes).values({
              projectId: data.projectId,
              leadId: result.leadId,
              text: mapped.notes.join('\n'),
            });
          }
          const key = result.created ? 'created' : result.merged ? 'merged' : 'already';
          summary = nextSummary(summary, key);
        }

        if (end >= totalRows) {
          const touched = summary.created + summary.merged > 0;
          await tx
            .update(csvImports)
            .set({ cursor: end, summary, status: 'done', finishedAt: new Date() })
            .where(eq(csvImports.id, row.id));
          const patch = {
            status: 'connected' as const,
            updatedAt: new Date(),
            ...(touched ? { lastDataAt: new Date() } : {}),
          };
          const updated = await tx
            .update(integrations)
            .set(patch)
            .where(
              and(eq(integrations.projectId, data.projectId), eq(integrations.platform, 'csv')),
            )
            .returning({ id: integrations.id });
          if (updated.length === 0) {
            await tx.insert(integrations).values({
              projectId: data.projectId,
              platform: 'csv',
              mode: 'live',
              ...patch,
            });
          }
          return true;
        }

        await tx.update(csvImports).set({ cursor: end, summary }).where(eq(csvImports.id, row.id));
        return false;
      });

      for (const created of armed) {
        await scheduleUnreviewed({
          projectId: data.projectId,
          leadId: created.leadId,
          since: receivedAt,
        });
      }
      if (finished) return;
    }
  } catch (err) {
    // Only mark permanently failed once retries are exhausted; transient failures stay `running` so pg-boss resumes.
    if (ctx.retryCount >= queuePolicies['csv.import'].retryLimit) {
      await markFailed(data.projectId, data.uploadId);
    }
    throw err;
  }
};
