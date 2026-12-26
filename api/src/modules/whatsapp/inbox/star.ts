import { sql } from 'drizzle-orm';
import type { SetChatStarRequest, SetChatStarResponse } from '../../../contracts/inbox.ts';
import { setChatStarRequest, setChatStarResponse } from '../../../contracts/inbox.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { withSystem, withTenant } from '../../../lib/tenant/index.ts';
import { charge, rules } from './limit.ts';

// R9: a star is per-user UI state, like the read marker: it is private to the person who set it, so it writes no audit
// row. Row-level security only lets a user touch their own rows. A client's database role may add a star but the
// delete policy of every tenant table is staff-only, so a removal runs as the system, scoped to this one project and
// filtered on the caller's own user id (the visibility check above already ran under the caller's own role).

export async function setChatStar(
  session: ResolvedSession,
  projectId: string,
  conversationId: string,
  raw: SetChatStarRequest,
): Promise<SetChatStarResponse> {
  const body = setChatStarRequest.parse(raw);
  await charge(session.userId, rules.inboxRead, 'inbox-read');
  const visible = await withTenant({ userId: session.userId, role: session.role }, async (tx) => {
    const found = await tx.execute<{ id: string }>(sql`
      select c.id from wa_conversations c
      where c.id = ${conversationId}::uuid and c.project_id = ${projectId}::uuid`);
    if (found.rows.length === 0) throw new AppError('NOT_FOUND');
    if (body.starred) {
      await tx.execute(sql`
        insert into wa_conversation_stars (project_id, conversation_id, user_id)
        values (${projectId}::uuid, ${conversationId}::uuid, ${session.userId}::uuid)
        on conflict (conversation_id, user_id) do nothing`);
    }
    return true;
  });
  if (visible && !body.starred) {
    await withSystem(projectId, (tx) =>
      tx.execute(sql`
        delete from wa_conversation_stars
        where project_id = ${projectId}::uuid
          and conversation_id = ${conversationId}::uuid
          and user_id = ${session.userId}::uuid`),
    );
  }
  return setChatStarResponse.parse({ starred: body.starred });
}
