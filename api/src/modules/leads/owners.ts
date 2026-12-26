import { and, asc, eq } from 'drizzle-orm';
import type { AssigneeChoice } from '../../contracts/tasks.ts';
import type { Tx } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { users } from '../auth/schema.ts';

// Who can own a lead or a task (R16): the client's own active users. SHARKX staff are never assignable; a lead or task
// a manager already had keeps them until someone changes it.

/** The client's active users, by name. Invited and disabled ones are not in it. */
export async function projectOwners(tx: Tx, projectId: string): Promise<AssigneeChoice[]> {
  return tx
    .select({ id: users.id, name: users.name })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(users.role, 'client'),
        eq(users.status, 'active'),
      ),
    )
    .orderBy(asc(users.name), asc(users.id));
}

/** The owner a new lead or task gets on its own: the client's only active user. Several, or none: nobody. */
export async function defaultOwner(tx: Tx, projectId: string): Promise<string | null> {
  const owners = await projectOwners(tx, projectId);
  return owners.length === 1 ? (owners[0]?.id ?? null) : null;
}
