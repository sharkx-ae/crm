import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import * as s from '../../src/db/schema/index.ts';
import { withSystem, withTenant } from '../../src/lib/tenant/index.ts';
import { expectDenied, first, seedWorld, type World } from '../helpers/db.ts';

// F3c: a marker is private to the user who wrote it. Staff can pass the standard policy;
// no service selects another user's marker (asserted here at the database wall too).
let w: World;

beforeAll(async () => {
  w = await seedWorld();
  await withSystem(w.a.projectId, (tx) =>
    tx.insert(s.waConversationReads).values({
      projectId: w.a.projectId,
      conversationId: w.a.conversationId,
      userId: w.manager,
      lastReadAt: new Date('2026-11-01T00:00:00Z'),
    }),
  );
});
afterAll(() => getPool().end());

const mine = (userId: string) =>
  withTenant({ userId, role: 'client' }, (tx) =>
    tx
      .select({ userId: s.waConversationReads.userId, projectId: s.waConversationReads.projectId })
      .from(s.waConversationReads),
  );

describe('wa_conversation_reads', () => {
  it('client A reads and updates only its own marker', async () => {
    const rows = await mine(w.clientA);
    expect(rows).toEqual([{ userId: w.clientA, projectId: w.a.projectId }]);

    const updated = await withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
      tx
        .update(s.waConversationReads)
        .set({ lastReadAt: new Date('2026-11-02T00:00:00Z') })
        .returning({ userId: s.waConversationReads.userId }),
    );
    expect(updated).toEqual([{ userId: w.clientA }]);
  });

  it("client A cannot read B's markers or another user's marker in A", async () => {
    const rows = await mine(w.clientA);
    expect(rows.some((r) => r.userId === w.manager)).toBe(false);
    expect(rows.some((r) => r.projectId === w.b.projectId)).toBe(false);

    const foreign = await withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
      tx
        .select({ id: s.waConversationReads.id })
        .from(s.waConversationReads)
        .where(eq(s.waConversationReads.projectId, w.b.projectId)),
    );
    expect(foreign).toEqual([]);
  });

  it('client A cannot insert a marker for another user or another project', async () => {
    await expectDenied(
      withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
        tx.insert(s.waConversationReads).values({
          projectId: w.a.projectId,
          conversationId: w.a.conversationId,
          userId: w.manager,
          lastReadAt: new Date(),
        }),
      ),
    );
    await expectDenied(
      withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
        tx.insert(s.waConversationReads).values({
          projectId: w.b.projectId,
          conversationId: w.b.conversationId,
          userId: w.clientA,
          lastReadAt: new Date(),
        }),
      ),
    );
  });

  it('staff can read every marker; system of A sees A only', async () => {
    const staff = await withTenant({ userId: w.manager, role: 'manager' }, (tx) =>
      tx
        .select({
          userId: s.waConversationReads.userId,
          projectId: s.waConversationReads.projectId,
        })
        .from(s.waConversationReads),
    );
    expect(staff.some((r) => r.userId === w.clientA && r.projectId === w.a.projectId)).toBe(true);
    expect(staff.some((r) => r.userId === w.manager && r.projectId === w.a.projectId)).toBe(true);
    expect(staff.some((r) => r.projectId === w.b.projectId)).toBe(true);

    const system = await withSystem(w.a.projectId, (tx) =>
      tx.select({ projectId: s.waConversationReads.projectId }).from(s.waConversationReads),
    );
    expect(system.length).toBeGreaterThan(0);
    expect(system.every((r) => r.projectId === w.a.projectId)).toBe(true);
  });

  it('delete is staff and system only', async () => {
    const clientDeleted = await withTenant({ userId: w.clientA, role: 'client' }, (tx) =>
      tx.delete(s.waConversationReads).returning({ id: s.waConversationReads.id }),
    );
    expect(clientDeleted).toEqual([]);

    const doomed = first(
      await withSystem(w.a.projectId, (tx) =>
        tx
          .insert(s.waConversationReads)
          .values({
            projectId: w.a.projectId,
            conversationId: w.a.conversationId,
            userId: w.superAdmin,
            lastReadAt: new Date(),
          })
          .returning({ id: s.waConversationReads.id }),
      ),
    );
    const staffDeleted = await withTenant({ userId: w.manager, role: 'manager' }, (tx) =>
      tx
        .delete(s.waConversationReads)
        .where(eq(s.waConversationReads.id, doomed.id))
        .returning({ id: s.waConversationReads.id }),
    );
    expect(staffDeleted).toEqual([{ id: doomed.id }]);

    const again = first(
      await withSystem(w.b.projectId, (tx) =>
        tx
          .insert(s.waConversationReads)
          .values({
            projectId: w.b.projectId,
            conversationId: w.b.conversationId,
            userId: w.superAdmin,
            lastReadAt: new Date(),
          })
          .returning({ id: s.waConversationReads.id }),
      ),
    );
    const systemDeleted = await withSystem(w.b.projectId, (tx) =>
      tx
        .delete(s.waConversationReads)
        .where(eq(s.waConversationReads.id, again.id))
        .returning({ id: s.waConversationReads.id }),
    );
    expect(systemDeleted).toEqual([{ id: again.id }]);
  });
});
