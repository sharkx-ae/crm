// `node src/db/remove-all-clients.ts [--apply]`
//
// Removes EVERY client (project) and, by cascade, its leads, contacts, chats, tasks, integrations and members, plus the
// client-role logins. Managers and the super admin are kept. One-off clean-up of demo data on a real database.
// - No flag = dry run: prints what would be deleted, writes nothing.
// - `--apply` deletes, in one transaction per client. Irreversible: take a Railway backup first.
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { withSystem } from '../lib/tenant/index.ts';
import { users } from '../modules/auth/schema.ts';
import { projects } from '../modules/projects/schema.ts';

export async function run(apply: boolean): Promise<void> {
  const clients = await withSystem(null, (tx) =>
    tx
      .select({
        id: projects.id,
        name: projects.name,
      })
      .from(projects),
  );
  const clientUsers = await withSystem(null, (tx) =>
    tx.select({ id: users.id }).from(users).where(eq(users.role, 'client')),
  );
  console.log(
    `${apply ? 'DELETING' : 'Dry run:'} ${clients.length} client(s), ${clientUsers.length} client login(s)`,
  );
  for (const c of clients) console.log(`  - ${c.name}`);
  if (!apply) return console.log('Nothing written. Re-run with --apply to delete.');

  for (const c of clients) {
    await withSystem(c.id, (tx) => tx.delete(projects).where(eq(projects.id, c.id)));
  }
  await withSystem(null, (tx) => tx.delete(users).where(eq(users.role, 'client')));
  const left = await withSystem(null, (tx) => tx.select({ id: projects.id }).from(projects));
  console.log(`Done. ${left.length} client(s) left.`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { apply: { type: 'boolean', default: false } } });
  try {
    await run(values.apply);
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed');
    process.exitCode = 1;
  } finally {
    const { getPool } = await import('./index.ts');
    await getPool().end();
  }
}
