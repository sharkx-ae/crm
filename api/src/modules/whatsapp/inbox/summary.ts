import { sql } from 'drizzle-orm';
import type { InboxSummary } from '../../../contracts/inbox.ts';
import { inboxSummary } from '../../../contracts/inbox.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { listWaNumbers } from '../service.ts';
import { charge, rules } from './limit.ts';

const EMPTY_CFG = { meta: null, ring: null };

type CountRow = { number_id: string; unread: number | string; total: number | string };

export async function getInboxSummary(
  session: ResolvedSession,
  projectId: string,
): Promise<InboxSummary> {
  await charge(session.userId, rules.inboxPoll, 'inbox-poll');
  const { numbers } = await listWaNumbers(session, projectId, EMPTY_CFG);
  const counts = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const res = await tx.execute<CountRow>(sql`
      select n.id as number_id,
             count(c.id) filter (
               where c.last_inbound_at > greatest(r.last_read_at, n.onboarded_at)
             )::int as unread,
             count(c.id)::int as total
      from wa_numbers n
      left join wa_conversations c on c.number_id = n.id and c.last_message_at is not null
      left join wa_conversation_reads r on r.conversation_id = c.id and r.user_id = ${session.userId}::uuid
      where n.project_id = ${projectId}::uuid
      group by n.id`);
    return res.rows;
  });
  const byId = new Map(counts.map((r) => [r.number_id, r]));
  let unreadChats = 0;
  let totalChats = 0;
  const out = numbers.map((n) => {
    const row = byId.get(n.id);
    const unread = Number(row?.unread ?? 0);
    const total = Number(row?.total ?? 0);
    unreadChats += unread;
    totalChats += total;
    return {
      id: n.id,
      phoneE164: n.phoneE164,
      label: n.label,
      syncState: n.syncState,
      syncPct: n.syncPct,
      onboardedAt: n.onboardedAt,
      health: n.health,
      healthReason: n.healthReason,
      needsReconnect: n.needsReconnect,
      unreadChats: unread,
    };
  });
  return inboxSummary.parse({
    numbers: out,
    unreadChats,
    totalChats,
    servedAt: new Date().toISOString(),
  });
}
