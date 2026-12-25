import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { changeKind, clientChangeKinds, clientNotificationKinds } from '../../contracts/common.ts';
import type { EventsResponse } from '../../contracts/http.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';

// GET /events (F14a). The feed is RLS-scoped: a client sees only its own client, and only the kinds
// the change_feed policy allows. A cursor with a gap under it (pruned rows) asks for a full refresh.

const PAGE = 100;
const uuid = z.uuid();

type Bound = { min: string | null; max: string | null };
type FeedRow = { id: string; kind: string; project_id: string; ref_id: string };

export async function listEvents(
  session: Pick<ResolvedSession, 'userId' | 'role'>,
  sinceRaw: string | undefined,
): Promise<EventsResponse> {
  return withTenant(session, async (tx) => {
    const bounds = await tx.execute<Bound>(
      sql`select min(id)::text as min, max(id)::text as max from change_feed`,
    );
    const min = bounds.rows[0]?.min != null ? BigInt(bounds.rows[0].min) : null;
    const max = bounds.rows[0]?.max != null ? BigInt(bounds.rows[0].max) : 0n;
    const since = sinceRaw !== undefined ? BigInt(sinceRaw) : null;

    if (since === null) {
      return { cursor: max.toString(), refresh: false, changes: [] };
    }
    // `0` means "I have not seen a row yet". The first visible id can be far above 1 because other
    // clients' rows sit in between, and that is not a prune. A real cursor is the id we issued.
    if (since > 0n && min === null) {
      return { cursor: '0', refresh: true, changes: [] };
    }
    if (since > 0n && min !== null && min > since + 1n) {
      return { cursor: max.toString(), refresh: true, changes: [] };
    }

    const page = await tx.execute<FeedRow>(sql`
      select id::text as id, kind, project_id, ref_id
      from change_feed
      where id > ${since.toString()}::bigint
      order by id
      limit ${PAGE}
    `);
    const allowed = session.role === 'client' ? new Set<string>(clientChangeKinds) : null;
    // A notification row's ref can belong to someone else's bell (a colleague's task). A client only sees a
    // notification ref that is one of their own bells, of a kind their bell shows.
    const visibleNotifs = new Set<string>();
    if (session.role === 'client') {
      const refs = page.rows.filter((row) => row.kind === 'notification').map((row) => row.ref_id);
      if (refs.length > 0) {
        const found = await tx.execute<{ ref_id: string }>(sql`
          select distinct ref_id::text as ref_id from notifications
          where user_id = ${session.userId}::uuid
            and kind in (${sql.join(
              clientNotificationKinds.map((k) => sql`${k}`),
              sql`, `,
            )})
            and ref_id in (${sql.join(
              refs.map((id) => sql`${id}::uuid`),
              sql`, `,
            )})
        `);
        for (const row of found.rows) visibleNotifs.add(row.ref_id);
      }
    }
    const changes: EventsResponse['changes'] = [];
    let cursor = since;
    for (const row of page.rows) {
      cursor = BigInt(row.id);
      const kind = changeKind.safeParse(row.kind);
      if (!kind.success) continue;
      if (allowed && !allowed.has(kind.data)) continue;
      if (
        session.role === 'client' &&
        kind.data === 'notification' &&
        !visibleNotifs.has(row.ref_id)
      ) {
        continue;
      }
      if (!uuid.safeParse(row.ref_id).success || !uuid.safeParse(row.project_id).success) continue;
      changes.push({ kind: kind.data, projectId: row.project_id, id: row.ref_id });
    }
    return { cursor: cursor.toString(), refresh: false, changes };
  });
}
