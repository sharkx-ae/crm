import { eq } from 'drizzle-orm';
import type { DeleteProjectRequest, DeleteProjectResponse } from '../../contracts/projects.ts';
import { can } from '../../contracts/session.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { audit } from '../audit/index.ts';
import { actorOf, lockClientUsersTx, removeClientUsersTx } from '../auth/index.ts';
import { users } from '../auth/schema.ts';
import { webhookEvents } from '../webhooks/schema.ts';
import { projects } from './schema.ts';

// R5 S2 · Delete a client (super admin). One transaction; the audit history stays. No platform is called: removing
// the integration rows is what makes this CRM refuse a later webhook from Meta, Google, TikTok, LinkedIn or Snapchat.

export async function deleteProject(
  session: ResolvedSession,
  projectId: string,
  input: DeleteProjectRequest,
): Promise<DeleteProjectResponse> {
  if (input.projectId !== projectId) throw new AppError('NOT_FOUND');
  if (!can(session, 'project.delete', projectId)) throw new AppError('FORBIDDEN');
  await withSystem(projectId, async (tx) => {
    const [project] = await tx
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!project) throw new AppError('NOT_FOUND'); // a second delete: no row, no audit row

    const members = await tx
      .select({ id: users.id, role: users.role })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, projectId));
    // Memberships are client users only. Any other role aborts with nothing deleted.
    if (members.some((m) => m.role !== 'client')) throw new AppError('CONFLICT');
    await lockClientUsersTx(
      tx,
      members.map((m) => m.id),
    );

    await audit(tx, {
      actor: actorOf(session),
      action: 'project.deleted',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { name: project.name },
    });
    await tx.delete(webhookEvents).where(eq(webhookEvents.projectId, projectId));
    await tx.delete(projects).where(eq(projects.id, projectId)); // cascades tenant rows, memberships, tokens
    // Whoever is also in another project keeps the account (R17).
    await removeClientUsersTx(
      tx,
      members.map((m) => m.id),
    );
  });
  return { ok: true };
}
