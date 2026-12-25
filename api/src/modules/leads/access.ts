import { type Action, can } from '../../contracts/session.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withSystem, withTenant } from '../../lib/tenant/index.ts';

/**
 * The service's own `can()` (the route checks too). A client asking about a client that is not its own gets
 * NOT_FOUND, never FORBIDDEN.
 */
export function assertCan(session: ResolvedSession, action: Action, projectId: string): void {
  if (can(session, action, projectId)) return;
  const foreign = session.role === 'client' && !session.projectIds.includes(projectId);
  throw new AppError(foreign ? 'NOT_FOUND' : 'FORBIDDEN');
}

/**
 * One client's leads and tasks, for staff or for one of its own users (R16). A client's database role cannot read its
 * teammates' names, the tasks or the lead events, so its transaction runs as the system scoped to this one project
 * (row-level security still allows no other project), after checking that the project is theirs. Call `assertCan` first.
 */
export function withProject<T>(
  session: ResolvedSession,
  projectId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (session.role !== 'client') return withTenant(session, fn);
  if (!session.projectIds.includes(projectId)) throw new AppError('NOT_FOUND');
  return withSystem(projectId, fn);
}
