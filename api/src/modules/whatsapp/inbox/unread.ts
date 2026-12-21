import { type SQL, sql } from 'drizzle-orm';

// The one place the unread rule lives (plan §4.3). GREATEST ignores null, so no marker means onboarded_at.
// History is older than onboarded_at, so it is never unread. A reconnect that restarts onboarded_at is the known limit.

export function markerJoin(userId: string): SQL {
  return sql`left join wa_conversation_reads r on r.conversation_id = c.id and r.user_id = ${userId}::uuid`;
}

/** R9: true while the signed-in user has starred the chat. Stars are per user, like the read marker. */
export function starredSql(userId: string): SQL {
  return sql`exists (select 1 from wa_conversation_stars st where st.conversation_id = c.id and st.user_id = ${userId}::uuid)`;
}

export function baselineSql(): SQL {
  return sql`greatest(r.last_read_at, n.onboarded_at)`;
}

export function unreadFilterSql(): SQL {
  return sql`c.last_inbound_at > ${baselineSql()}`;
}
