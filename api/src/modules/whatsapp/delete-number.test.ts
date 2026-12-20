import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  seedUser,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { polledCfg } from '../../../tests/helpers/polled-world.ts';
import { getPool } from '../../db/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { deleteWhatsAppNumber, previewNumberDelete } from './delete-number.ts';
import { recordMessageTx } from './record-message.ts';
import { waNumbers } from './schema.ts';

// R7 S2 on a real database: deleting a number removes its chats, messages and the people only reachable through it, keeps
// a person who also chats on another number, and writes one audit row with counts only.

const db = rawClient();
beforeAll(() => db.connect());
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

const log = { warn: () => undefined };
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
let seq = 0;
const phone = () =>
  `+97150${String(++seq + Math.floor(Math.random() * 1e4) * 1000).padStart(7, '0')}`;

async function newClient() {
  const projectId = randomUUID();
  const admin = await seedUser({ role: 'manager' });
  const ids = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Del ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    const rows = await tx
      .insert(waNumbers)
      .values(
        [1, 2].map(() => ({
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: `pn-${randomUUID()}`,
          wabaId: `waba-${randomUUID()}`,
        })),
      )
      .returning({ id: waNumbers.id });
    return { a: rows[0]?.id ?? '', b: rows[1]?.id ?? '' };
  });
  const session: ResolvedSession = {
    userId: admin.id,
    role: 'super_admin',
    projectIds: [],
    locale: 'en',
    stage: 'active',
    sessionId: randomUUID(),
    name: 'Super Admin',
    email: admin.email,
  };
  return { projectId, ...ids, session };
}

async function say(projectId: string, numberId: string, customerPhone: string, count: number) {
  for (let i = 0; i < count; i++) {
    await withSystem(projectId, (tx) =>
      recordMessageTx(
        tx,
        {
          projectId,
          numberId,
          waMessageId: `wamid.T_${randomUUID()}`,
          direction: 'in',
          customerPhone,
          ts: '2026-11-20T10:00:00.000Z',
          type: 'text',
          text: 'hello',
          origin: 'customer',
        },
        { contactName: 'Person' },
      ).then((o) => o.afterCommit()),
    );
  }
}

const n = async (sql: string, p: unknown[]) =>
  Number((await db.query<{ n: string }>(sql, p)).rows[0]?.n);

describe('deleteWhatsAppNumber', () => {
  it('removes the number, its chats, messages and the people only on it; keeps a person on another number', async () => {
    const c = await newClient();
    const only = [phone(), phone(), phone()];
    const both = phone();
    for (const p of only) await say(c.projectId, c.a, p, 2);
    await say(c.projectId, c.a, both, 1);
    await say(c.projectId, c.b, both, 1);

    const preview = await previewNumberDelete(c.session, c.projectId, c.a);
    expect(preview).toMatchObject({ chats: 4, messages: 7, contacts: 3 });

    const started = Date.now();
    const out = await deleteWhatsAppNumber(c.session, c.projectId, c.a, polledCfg, log);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(out).toMatchObject({ chats: 4, messages: 7, contacts: 3 });

    expect(await n('select count(*) n from wa_numbers where id = $1', [c.a])).toBe(0);
    expect(await n('select count(*) n from wa_numbers where id = $1', [c.b])).toBe(1);
    expect(await n('select count(*) n from contacts where project_id = $1', [c.projectId])).toBe(1);
    expect(
      await n('select count(*) n from wa_conversations where project_id = $1', [c.projectId]),
    ).toBe(1);
    expect(await n('select count(*) n from wa_messages where project_id = $1', [c.projectId])).toBe(
      1,
    );
    expect(
      await n(
        `select count(*) n from audit_log where project_id = $1 and action = 'wa_number.deleted'`,
        [c.projectId],
      ),
    ).toBe(1);
  });

  it('copes with a big number: many chats and messages in one delete', async () => {
    const c = await newClient();
    for (let i = 0; i < 60; i++) await say(c.projectId, c.a, phone(), 3);
    const started = Date.now();
    const out = await deleteWhatsAppNumber(c.session, c.projectId, c.a, polledCfg, log);
    console.info('delete of 60 chats took ms', Date.now() - started);
    expect(out).toMatchObject({ chats: 60, messages: 180, contacts: 60 });
    expect(await n('select count(*) n from contacts where project_id = $1', [c.projectId])).toBe(0);
  }, 120_000);
});

describe('DELETE /projects/:projectId/whatsapp/numbers/:numberId (the route web calls)', () => {
  it('answers 200 with the counts, as the super admin, with no body', async () => {
    const { app, mail } = await buildTestApp();
    try {
      const c = await newClient();
      for (let i = 0; i < 5; i++) await say(c.projectId, c.a, phone(), 2);
      const sa = await signInSuperAdmin(app, mail);
      const res = await app.inject({
        method: 'DELETE',
        url: `/projects/${c.projectId}/whatsapp/numbers/${c.a}`,
        headers: asSession(sa.token),
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ chats: 5, messages: 10, contacts: 5 });
    } finally {
      await app.close();
    }
  }, 60_000);
});
