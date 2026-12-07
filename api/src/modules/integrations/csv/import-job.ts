import { and, eq } from 'drizzle-orm';
import { csvMapping } from '../../../contracts/csv.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import type { JobHandler } from '../../../worker/run-job.ts';
import { scheduleUnreviewed } from '../../automation/timer.ts';
import { normaliseEmail } from '../../contacts/index.ts';
import { applyMapping, ingestLeadTx, normalisePhone } from '../../leads/index.ts';
import { notes } from '../../leads/schema.ts';
import { projects } from '../../projects/schema.ts';
import { integrations } from '../hub/schema.ts';
import { type CsvSummary, csvImports } from './schema.ts';

// One row per transaction, together with the cursor. A crash rolls both back, so a later run retries
// that row. `ingestLeadTx` is not followed by `afterCommit`: a file must not write one bell row per lead.
// A created lead still arms unreviewed rules, after the row commits.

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

export const csvImport: JobHandler<'csv.import'> = async (data) => {
  const mapping = csvMapping.safeParse(data.mapping);
  if (!mapping.success) {
    await markFailed(data.projectId, data.uploadId);
    throw new Error('bad_mapping');
  }

  try {
    for (;;) {
      const receivedAt = new Date();
      const armed: { leadId: string }[] = [];
      const finished = await withSystem(data.projectId, async (tx) => {
        const [row] = await tx
          .select()
          .from(csvImports)
          .where(eq(csvImports.id, data.uploadId))
          .for('update');
        if (!row || row.status === 'done' || row.status === 'failed') return true;
        if (row.cursor >= row.rows.length) {
          const summary = row.summary;
          const touched = summary.created + summary.merged > 0;
          await tx
            .update(csvImports)
            .set({ status: 'done', finishedAt: new Date() })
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

        const index = row.cursor;
        const cells = row.rows[index] ?? [];
        const answers: Record<string, string> = {};
        row.headers.forEach((header, i) => {
          answers[header] = cells[i] ?? '';
        });
        const mapped = applyMapping(answers, mapping.data);
        const [project] = await tx
          .select({ city: projects.city })
          .from(projects)
          .where(eq(projects.id, data.projectId));
        const phone = normalisePhone(mapped.phone, project?.city);
        const email = normaliseEmail(mapped.email);
        if (!(phone?.valid || email)) {
          await tx
            .update(csvImports)
            .set({
              cursor: index + 1,
              summary: nextSummary(row.summary, 'skipped', {
                row: index + 1,
                reason: 'no_contact',
              }),
            })
            .where(eq(csvImports.id, row.id));
          return false;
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
        await tx
          .update(csvImports)
          .set({ cursor: index + 1, summary: nextSummary(row.summary, key) })
          .where(eq(csvImports.id, row.id));
        return false;
      });
      const created = armed[0];
      if (created) {
        await scheduleUnreviewed({
          projectId: data.projectId,
          leadId: created.leadId,
          since: receivedAt,
        });
      }
      if (finished) return;
    }
  } catch (err) {
    await markFailed(data.projectId, data.uploadId);
    throw err;
  }
};
