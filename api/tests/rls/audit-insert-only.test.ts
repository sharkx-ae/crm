import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { withSystem, withTenant } from '../../src/lib/tenant/index.ts';
import { audit } from '../../src/modules/audit/index.ts';
import { seedWorld } from '../helpers/db.ts';

// F15e S4: prove that audit_log is insert-only for the real app_user role (no UPDATE or DELETE).
describe('audit_log insert-only enforcement (app_user)', () => {
  afterAll(() => getPool().end());

  it('allows app_user INSERT and rejects UPDATE and DELETE on audit_log', async () => {
    const world = await seedWorld();
    const rowId = await withSystem(world.a.projectId, async (tx) => {
      await audit(tx, {
        actor: { kind: 'user', id: world.superAdmin },
        action: 'audit.insert_only_probe',
        projectId: world.a.projectId,
      });
      const res = await tx.execute<{ id: string }>(
        sql`select id from audit_log where action = 'audit.insert_only_probe' order by at desc limit 1`,
      );
      return res.rows[0]?.id;
    });
    expect(rowId).toBeTruthy();

    const denied = (err: unknown) => {
      const parts: string[] = [];
      let current: unknown = err;
      for (let i = 0; i < 5 && current instanceof Error; i++) {
        parts.push(current.message);
        current = current.cause;
      }
      return /permission denied/i.test(parts.join('\n'));
    };

    await expect(
      withTenant({ userId: world.superAdmin, role: 'super_admin' }, (tx) =>
        tx.execute(sql`update audit_log set action = 'tampered' where id = ${rowId}`),
      ),
    ).rejects.toSatisfy(denied);

    await expect(
      withTenant({ userId: world.superAdmin, role: 'super_admin' }, (tx) =>
        tx.execute(sql`delete from audit_log where id = ${rowId}`),
      ),
    ).rejects.toSatisfy(denied);
  });
});
