import { and, eq } from 'drizzle-orm';
import {
  type ConversionMappingRow,
  type ConversionMappingsResponse,
  conversionMappingStatuses,
  type SaveConversionMappingRequest,
} from '../../contracts/conversion.ts';
import type { LeadStatus } from '../../contracts/common.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { assertCan } from '../leads/access.ts';
import { projects } from '../projects/schema.ts';
import { conversionMappings } from './schema.ts';

// The mapping table of Settings → Conversion feedback (F11b). Staff only: `conversion.manage`, on the route and here.
// `changeStatus` writes outbox rows only for an ENABLED mapping, and the sender re-reads the mapping when it sends.

/**
 * What a new client starts with (mockup values; Won and Junk are cut). Google starts empty: a conversion action id
 * exists only once the client has made one in Google Ads, and without it no Google row is created.
 */
export const DEFAULT_MAPPINGS: readonly ConversionMappingRow[] = [
  { status: 'new', metaEvent: 'Lead', googleEvent: null, enabled: true },
  { status: 'mql', metaEvent: 'Marketing qualified', googleEvent: null, enabled: true },
  { status: 'sql', metaEvent: 'Sales qualified', googleEvent: null, enabled: true },
  { status: 'not_qualified', metaEvent: 'Disqualified', googleEvent: null, enabled: false },
];

/** Inside the transaction that creates the client (and the backfill migration, in SQL): rows that exist stay as they are. */
export async function ensureDefaultMappings(tx: Tx, projectId: string): Promise<void> {
  await tx
    .insert(conversionMappings)
    .values(DEFAULT_MAPPINGS.map((m) => ({ projectId, ...m })))
    .onConflictDoNothing();
}

/** A staff session passes can() for any project id, so an unknown one must end as 404 here, not as a foreign-key error. */
async function assertProject(tx: Tx, projectId: string): Promise<void> {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!row) throw new AppError('NOT_FOUND');
}

/** All four statuses, in order. A status with no row (never created) reads as off: nothing is sent for it. */
export async function listMappings(
  session: ResolvedSession,
  projectId: string,
): Promise<ConversionMappingsResponse> {
  assertCan(session, 'conversion.manage', projectId);
  return withTenant(session, async (tx) => {
    await assertProject(tx, projectId);
    const rows = await tx
      .select({
        status: conversionMappings.status,
        metaEvent: conversionMappings.metaEvent,
        googleEvent: conversionMappings.googleEvent,
        enabled: conversionMappings.enabled,
      })
      .from(conversionMappings)
      .where(eq(conversionMappings.projectId, projectId));
    const by = new Map(rows.map((r) => [r.status, r]));
    return {
      items: conversionMappingStatuses.map(
        (status) =>
          by.get(status) ?? { status, metaEvent: null, googleEvent: null, enabled: false },
      ),
    };
  });
}

/** Upsert one status and write exactly one audit row (the status, the switch and which fields changed; no names). */
export async function saveMapping(
  session: ResolvedSession,
  projectId: string,
  status: LeadStatus,
  input: SaveConversionMappingRequest,
): Promise<ConversionMappingRow> {
  assertCan(session, 'conversion.manage', projectId);
  return withTenant(session, async (tx) => {
    await assertProject(tx, projectId);
    const [before] = await tx
      .select({
        metaEvent: conversionMappings.metaEvent,
        googleEvent: conversionMappings.googleEvent,
        enabled: conversionMappings.enabled,
      })
      .from(conversionMappings)
      .where(
        and(eq(conversionMappings.projectId, projectId), eq(conversionMappings.status, status)),
      );
    await tx
      .insert(conversionMappings)
      .values({ projectId, status, ...input })
      .onConflictDoUpdate({
        target: [conversionMappings.projectId, conversionMappings.status],
        set: input,
      });
    const changed = (['metaEvent', 'googleEvent', 'enabled'] as const).filter(
      (k) => (before?.[k] ?? (k === 'enabled' ? false : null)) !== input[k],
    );
    await audit(tx, {
      actor: actorOf(session),
      action: 'conversion.mapping_saved',
      projectId,
      entity: 'conversion_mapping',
      entityId: projectId,
      meta: { status, enabled: input.enabled, changed },
    });
    return { status, ...input };
  });
}
