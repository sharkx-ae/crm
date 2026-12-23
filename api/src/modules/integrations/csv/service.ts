import { and, eq, sql } from 'drizzle-orm';
import type {
  ConnectStep,
  CsvImportResponse,
  CsvMapping,
  CsvStageResponse,
} from '../../../contracts/index.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import type { enqueue as enqueueFn } from '../../../lib/queue/index.ts';
import { withSystem, withTenant } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { assertCan } from '../../leads/index.ts';
import { integrations } from '../hub/schema.ts';
import { hasContactColumn, suggestMapping } from './detect.ts';
import { parseLeadFile } from './spreadsheet.ts';
import { type CsvSummary, csvImports } from './schema.ts';

export const csvDescriptor = {
  platform: 'csv' as const,
  release: 'live' as const,
  steps: [
    { kind: 'upload', labelKey: 'wizard.step.upload' },
    { kind: 'mapping', labelKey: 'wizard.step.mapping' },
  ] satisfies ConnectStep[],
};

const emptySummary = (): CsvSummary => ({
  created: 0,
  merged: 0,
  skipped: 0,
  already: 0,
  skips: [],
});

/** The integration row the hub reads. Not connected until an import finishes. */
export async function startCsv(
  session: ResolvedSession,
  projectId: string,
): Promise<{ integrationId: string; reconnect: boolean }> {
  assertCan(session, 'integration.manage', projectId);
  return withTenant(session, async (tx) => {
    const [existing] = await tx
      .select({ id: integrations.id })
      .from(integrations)
      .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'csv')));
    let integrationId = existing?.id;
    if (!integrationId) {
      const [created] = await tx
        .insert(integrations)
        .values({ projectId, platform: 'csv', status: 'not_connected', mode: 'live' })
        .returning({ id: integrations.id });
      integrationId = created?.id;
    }
    if (!integrationId) throw new AppError('INTERNAL');
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.connect_started',
      projectId,
      entity: 'integration',
      entityId: integrationId,
      meta: { platform: 'csv', reconnect: !!existing },
    });
    return { integrationId, reconnect: !!existing };
  });
}

export async function stageCsv(
  session: ResolvedSession,
  projectId: string,
  raw: string | Uint8Array,
): Promise<CsvStageResponse> {
  assertCan(session, 'integration.manage', projectId);
  // Any CSV or Excel file: the columns are found from their names and values, the rest stay as extra fields.
  const parsed = parseLeadFile(raw);
  const suggested = suggestMapping(parsed.headers, parsed.rows);
  if (!hasContactColumn(suggested)) {
    throw new AppError('VALIDATION', { details: { reason: 'no_contact_column' } });
  }
  // csv_imports is client_access none. A client may import (integration.manage) but withTenant
  // cannot write this table. withSystem after the check; the response never includes the rows.
  return withSystem(projectId, async (tx) => {
    const [row] = await tx
      .insert(csvImports)
      .values({
        projectId,
        status: 'staged',
        headers: parsed.headers,
        rows: parsed.rows,
        summary: emptySummary(),
      })
      .returning({ id: csvImports.id });
    if (!row) throw new AppError('INTERNAL');
    await audit(tx, {
      actor: actorOf(session),
      action: 'csv.staged',
      projectId,
      entity: 'csv_import',
      entityId: row.id,
      meta: { uploadId: row.id, rows: parsed.rows.length },
    });
    return {
      uploadId: row.id,
      headers: parsed.headers,
      sample: parsed.rows[0] ?? parsed.headers.map(() => ''),
      suggested,
      rowCount: parsed.rows.length,
    };
  });
}

export async function beginCsv(
  session: ResolvedSession,
  projectId: string,
  uploadId: string,
  mapping: CsvMapping,
  enqueue: typeof enqueueFn,
): Promise<CsvImportResponse> {
  assertCan(session, 'integration.manage', projectId);
  // Same as stageCsv: the client is allowed to start, and the table is staff-or-system only.
  const response = await withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({
        id: csvImports.id,
        status: csvImports.status,
        summary: csvImports.summary,
        rowCount: sql<number>`jsonb_array_length(${csvImports.rows})`.mapWith(Number),
      })
      .from(csvImports)
      .where(and(eq(csvImports.id, uploadId), eq(csvImports.projectId, projectId)))
      .for('update');
    if (!row) throw new AppError('NOT_FOUND');
    if (row.status !== 'staged' && row.status !== 'running') {
      throw new AppError('CONFLICT', { details: { reason: 'import_closed' } });
    }
    if (row.status === 'staged') {
      await tx
        .update(csvImports)
        .set({ status: 'running', mapping })
        .where(eq(csvImports.id, uploadId));
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'csv.import_started',
      projectId,
      entity: 'csv_import',
      entityId: uploadId,
      meta: { uploadId, rows: row.rowCount },
    });
    const summary = row.summary ?? emptySummary();
    return {
      uploadId: row.id,
      status: 'running' as const,
      rowCount: row.rowCount,
      summary: {
        created: summary.created,
        merged: summary.merged,
        skipped: summary.skipped,
        already: summary.already,
      },
      skips: (summary.skips ?? []).slice(0, 50),
    };
  });
  // After commit. singletonKey keeps a second start from running the file twice.
  await enqueue('csv.import', { projectId, uploadId, mapping }, { singletonKey: uploadId });
  return response;
}

export async function readCsv(
  session: ResolvedSession,
  projectId: string,
  uploadId: string,
): Promise<CsvImportResponse> {
  assertCan(session, 'integration.manage', projectId);
  // withSystem after can(): client_access is none, so withTenant would hide the summary from a client
  // who is allowed to import. The cells themselves are not selected.
  return withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({
        id: csvImports.id,
        status: csvImports.status,
        summary: csvImports.summary,
        rowCount: sql<number>`jsonb_array_length(${csvImports.rows})`.mapWith(Number),
      })
      .from(csvImports)
      .where(and(eq(csvImports.id, uploadId), eq(csvImports.projectId, projectId)));
    if (!row) throw new AppError('NOT_FOUND');
    const summary = row.summary ?? emptySummary();
    return {
      uploadId: row.id,
      status: row.status as CsvImportResponse['status'],
      rowCount: row.rowCount,
      summary: {
        created: summary.created,
        merged: summary.merged,
        skipped: summary.skipped,
        already: summary.already,
      },
      skips: (summary.skips ?? []).slice(0, 50),
    };
  });
}
