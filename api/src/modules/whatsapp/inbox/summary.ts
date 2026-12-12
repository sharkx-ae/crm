import { eq, sql } from 'drizzle-orm';
import type { InboxSummary } from '../../../contracts/inbox.ts';
import { inboxSummary } from '../../../contracts/inbox.ts';
import { waHealthReason } from '../../../contracts/whatsapp.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withTenant } from '../../../lib/tenant/index.ts';
import { projects } from '../../projects/schema.ts';
import { charge, rules } from './limit.ts';

type SummaryRow = {
  id: string;
  phone_e164: string;
  label: string | null;
  sync_state: string;
  sync_pct: number;
  onboarded_at: Date | string;
  health: string;
  health_reason: string | null;
  unread: number | string;
  total: number | string;
};

export async function getInboxSummary(
  session: ResolvedSession,
  projectId: string,
): Promise<InboxSummary> {
  await charge(session.userId, rules.inboxPoll, 'inbox-poll');
  const rows = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const [proj] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!proj) throw new AppError('NOT_FOUND');

    const res = await tx.execute<SummaryRow>(sql`
      select n.id, n.phone_e164, n.label, n.sync_state, n.sync_pct,
             n.onboarded_at, n.health, n.health_reason,
             count(c.id) filter (
               where c.last_inbound_at > greatest(r.last_read_at, n.onboarded_at)
             )::int as unread,
             count(c.id)::int as total
      from wa_numbers n
      left join wa_conversations c on c.number_id = n.id and c.last_message_at is not null
      left join wa_conversation_reads r on r.conversation_id = c.id and r.user_id = ${session.userId}::uuid
      where n.project_id = ${projectId}::uuid
      group by n.id
      order by n.created_at asc, n.id asc`);
    return res.rows;
  });

  let unreadChats = 0;
  let totalChats = 0;
  const out = rows.map((n) => {
    const unread = Number(n.unread ?? 0);
    const total = Number(n.total ?? 0);
    unreadChats += unread;
    totalChats += total;
    const onboardedAt =
      n.onboarded_at instanceof Date
        ? n.onboarded_at.toISOString()
        : new Date(n.onboarded_at).toISOString();
    return {
      id: n.id,
      phoneE164: n.phone_e164,
      label: n.label,
      syncState: n.sync_state,
      syncPct: Number(n.sync_pct),
      onboardedAt,
      health: n.health,
      healthReason: waHealthReason.safeParse(n.health_reason).data ?? null,
      needsReconnect: n.health !== 'connected' || n.sync_state === 'missed',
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
