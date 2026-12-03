import { eq } from 'drizzle-orm';
import type { AutomationSettings } from '../../contracts/automation.ts';
import { type Action, can } from '../../contracts/session.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/index.ts';
import { projects } from '../projects/schema.ts';

// Settings → Automation (F12). Staff only. The two fields stay off projectDetail.

function assertCan(session: ResolvedSession, action: Action, projectId: string): void {
  if (can(session, action, projectId)) return;
  const foreign = session.role === 'client' && !session.projectIds.includes(projectId);
  throw new AppError(foreign ? 'NOT_FOUND' : 'FORBIDDEN');
}

const columns = {
  roundRobin: projects.roundRobin,
  firstReplyMinutes: projects.firstReplyMinutes,
};

/** GET /projects/:projectId/automation. */
export async function getAutomationSettings(
  session: ResolvedSession,
  projectId: string,
): Promise<AutomationSettings> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    const [row] = await tx.select(columns).from(projects).where(eq(projects.id, projectId));
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  });
}

/** PATCH /projects/:projectId/automation. One audit row: the switch and the window, nothing else. */
export async function saveAutomationSettings(
  session: ResolvedSession,
  projectId: string,
  input: AutomationSettings,
): Promise<AutomationSettings> {
  assertCan(session, 'automation.manage', projectId);
  return withTenant(session, async (tx) => {
    const [row] = await tx
      .update(projects)
      .set({
        roundRobin: input.roundRobin,
        firstReplyMinutes: input.firstReplyMinutes,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning(columns);
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'automation.settings_saved',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { roundRobin: row.roundRobin, firstReplyMinutes: row.firstReplyMinutes },
    });
    return row;
  });
}
