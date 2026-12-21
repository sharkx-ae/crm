import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import { TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../../../tests/helpers/whatsapp.ts';
import { WA_WINDOW_MS } from '../../contracts/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { putToken } from '../integrations/connect/store.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { GraphError, setGraphFetch } from './graph.ts';
import { getInboxThread } from './inbox/thread.ts';
import { processWhatsappPayload } from './process.ts';
import { recordMessageTx } from './record-message.ts';
import { waNumbers } from './schema.ts';
import { retryWhatsAppMessage, sendWhatsAppMessage } from './send.ts';
import { failureOf, isRetryable } from './send-errors.ts';
import {
  closeStuckSend,
  deliverMessage,
  mayHaveSent,
  STUCK_SEND_AFTER_MS,
  sweepStuckSends,
} from './send-worker.ts';
import { applyStatusTx, parseStatuses } from './status.ts';

// R8 S1 on a real database with a faked Graph: the window boundary, who may send, double submit, the worker (sent, permanent
// failure, retry), delivery receipts in any order and the echo that arrives before the wamid is stored.

const TOKEN = 'EAAFIXTUREsendTOKEN0123456789';
const ring = parseKeyring(TEST_ENC_KEY);
const meta = {
  appId: TEST_APP_ID,
  appSecret: TEST_APP_SECRET,
  graphVersion: 'v23.0',
  limited: false,
};
const deps = { meta, ring };
const db = rawClient();
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
const noQueue = { enqueue: async () => 'job' };
const now = new Date('2026-12-20T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

beforeAll(() => db.connect());
afterEach(() => setGraphFetch(undefined));
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type World = {
  projectId: string;
  numberId: string;
  conversationId: string;
  staff: ResolvedSession;
  client: ResolvedSession;
  customer: string;
  wabaId: string;
  phoneNumberId: string;
};

async function world(
  o: { inboundAgo?: number; health?: 'connected' | 'broken' } = {},
): Promise<World> {
  const projectId = randomUUID();
  const wabaId = `1${digits(14)}`;
  const phoneNumberId = `pn-${randomUUID()}`;
  const staffUser = await seedUser({ role: 'manager' });
  const clientUser = await seedUser({ role: 'client' });
  const numberId = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Send ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    const [n] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${digits(8)}`,
        phoneNumberId,
        wabaId,
        health: o.health ?? 'connected',
      })
      .returning({ id: waNumbers.id });
    const [integration] = await tx
      .insert(integrations)
      .values({ projectId, platform: 'whatsapp', status: 'connected', mode: 'live' })
      .returning({ id: integrations.id });
    if (!integration) throw new Error('no integration');
    await putToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: wabaId,
      value: TOKEN,
      expiresAt: null,
    });
    return n?.id ?? '';
  });
  const customer = `+97150${digits(7)}`;
  const out = await withSystem(projectId, (tx) =>
    recordMessageTx(tx, {
      projectId,
      numberId,
      waMessageId: `wamid.IN_${randomUUID()}`,
      direction: 'in',
      customerPhone: customer,
      ts: ago(o.inboundAgo ?? 60_000),
      type: 'text',
      text: 'hello',
      origin: 'customer',
    }),
  );
  const conv = await db.query<{ conversation_id: string }>(
    'select conversation_id from wa_messages where id = $1',
    [out.result.messageId],
  );
  const base = { locale: 'en' as const, stage: 'active' as const, sessionId: randomUUID() };
  return {
    projectId,
    numberId,
    conversationId: conv.rows[0]?.conversation_id ?? '',
    customer,
    wabaId,
    phoneNumberId,
    staff: {
      ...base,
      userId: staffUser.id,
      role: 'manager',
      projectIds: [],
      name: 'S',
      email: staffUser.email,
    },
    client: {
      ...base,
      userId: clientUser.id,
      role: 'client',
      projectIds: [projectId],
      name: 'C',
      email: clientUser.email,
    },
  };
}

const send = (w: World, text = 'On our way', id: string = randomUUID(), at = now) =>
  sendWhatsAppMessage(
    w.staff,
    w.projectId,
    w.conversationId,
    { text, clientRequestId: id },
    { ...noQueue, now: () => at },
  );

const rowOf = async (id: string) =>
  (
    await db.query<{
      status: string | null;
      error_code: string | null;
      wa: string;
      origin: string;
    }>('select status, error_code, wa_message_id as wa, origin from wa_messages where id = $1', [
      id,
    ])
  ).rows[0];

async function reason(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return (e.details?.reason as string | undefined) ?? e.code;
    throw e;
  }
  return undefined;
}

const graphOk = (wamid: string, seen?: string[]) =>
  setGraphFetch(async (url, init) => {
    seen?.push(`${new URL(url).pathname.replace(/\/v\d+\.\d+/, '')} ${String(init.body)}`);
    return new Response(JSON.stringify({ messages: [{ id: wamid }] }), { status: 200 });
  });
const graphFail = (status: number, code: number) =>
  setGraphFetch(async () => new Response(JSON.stringify({ error: { code } }), { status }));

describe('R8 send: rules', () => {
  it('queues a pending crm row for staff inside the window, with one audit row', async () => {
    const w = await world();
    const out = await send(w);
    expect(out).toMatchObject({ status: 'pending', duplicate: false });
    const r = await rowOf(out.messageId);
    expect(r).toMatchObject({ status: 'pending', origin: 'crm' });
    expect(r?.wa).toBe(`crm:${out.messageId}`);
    const audits = await db.query(
      `select meta from audit_log where action = 'whatsapp.message_sent' and entity_id = $1`,
      [out.messageId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(JSON.stringify(audits.rows[0])).not.toContain('On our way');
  });

  it('a client user can send on their own project, and the audit row names a client', async () => {
    const w = await world();
    const out = await sendWhatsAppMessage(
      w.client,
      w.projectId,
      w.conversationId,
      { text: 'hi', clientRequestId: randomUUID() },
      { ...noQueue, now: () => now },
    );
    expect(out.status).toBe('pending');
    const a = await db.query(
      `select actor_kind from audit_log where action = 'whatsapp.message_sent' and entity_id = $1`,
      [out.messageId],
    );
    expect(a.rows).toEqual([{ actor_kind: 'client' }]);
  });

  it('a client user cannot send on another client project', async () => {
    const w = await world();
    const other = await world();
    const p = sendWhatsAppMessage(w.client, other.projectId, other.conversationId, {
      text: 'hi',
      clientRequestId: randomUUID(),
    });
    await expect(p).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses at 24 h exactly and accepts one second before', async () => {
    const w = await world({ inboundAgo: 0 });
    const inbound = await db.query<{ ts: string }>(
      'select last_inbound_at as ts from wa_conversations where id = $1',
      [w.conversationId],
    );
    const last = new Date(inbound.rows[0]?.ts ?? '').getTime();
    expect(await reason(send(w, 'x', randomUUID(), new Date(last + WA_WINDOW_MS)))).toBe(
      'window_closed',
    );
    const ok = await send(w, 'x', randomUUID(), new Date(last + WA_WINDOW_MS - 1000));
    expect(ok.status).toBe('pending');
  });

  it('refuses from a number that is not connected', async () => {
    const w = await world({ health: 'broken' });
    expect(await reason(send(w))).toBe('number_not_connected');
  });

  it('a double submit with the same request id is one message', async () => {
    const w = await world();
    const id = randomUUID();
    const a = await send(w, 'once', id);
    const b = await send(w, 'once', id);
    expect(b).toMatchObject({ messageId: a.messageId, duplicate: true });
    const n = await db.query(
      `select count(*)::int as n from wa_messages where origin = 'crm' and conversation_id = $1`,
      [w.conversationId],
    );
    expect(n.rows[0]).toMatchObject({ n: 1 });
  });
});

describe('R8 send: worker', () => {
  it('sends once, stores the wamid and sets sent; a repeat run sends nothing', async () => {
    const w = await world();
    const { messageId } = await send(w);
    const seen: string[] = [];
    graphOk('wamid.OUT_1', seen);
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('/messages');
    expect(seen[0]).toContain(w.customer.slice(1));
    expect(await rowOf(messageId)).toMatchObject({ status: 'sent', wa: 'wamid.OUT_1' });
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('skipped');
    expect(seen).toHaveLength(1);
  });

  it('a permanent refusal marks failed with a mapped reason and one audit row', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphFail(400, 131026);
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('failed');
    expect(await rowOf(messageId)).toMatchObject({
      status: 'failed',
      error_code: 'not_on_whatsapp',
    });
    const a = await db.query(
      `select 1 from audit_log where action = 'whatsapp.message_failed' and entity_id = $1`,
      [messageId],
    );
    expect(a.rows).toHaveLength(1);
  });

  it('Meta trouble throws for a retry, then fails on the last attempt; Retry puts it back', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphFail(503, 0);
    await expect(deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).rejects.toThrow();
    expect((await rowOf(messageId))?.status).toBe('pending');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 3, deps)).toBe('failed');
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unavailable' });

    const again = await retryWhatsAppMessage(w.staff, w.projectId, messageId, {
      ...noQueue,
      now: () => now,
    });
    expect(again.status).toBe('pending');
    graphOk('wamid.OUT_2');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
  });

  it('Retry after a failed receipt (Meta id already stored) really sends again', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphOk('wamid.OUT_R1');
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    await withSystem(w.projectId, (tx) =>
      applyStatusTx(tx, w.projectId, { wamid: 'wamid.OUT_R1', status: 'failed', code: 131056 }),
    );
    expect((await rowOf(messageId))?.status).toBe('failed');
    await retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now });
    const seen: string[] = [];
    graphOk('wamid.OUT_R2', seen);
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
    expect(seen).toHaveLength(1);
    expect(await rowOf(messageId)).toMatchObject({ status: 'sent', wa: 'wamid.OUT_R2' });
  });

  it('a NUL byte is dropped, and a message of only NULs is refused (never a 500)', async () => {
    const w = await world();
    const ok = await send(w, 'hi\u0000 there');
    const r = await db.query<{ text: string }>('select text from wa_messages where id = $1', [
      ok.messageId,
    ]);
    expect(r.rows[0]?.text).toBe('hi there');
    expect(await reason(send(w, '\u0000\u0000 '))).toBe('VALIDATION');
  });

  it('Retry is refused for a failure that cannot pass', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphFail(400, 131026);
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    expect(
      await reason(
        retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now }),
      ),
    ).toBe('not_retryable');
  });

  it('a queue that is down leaves a retryable failed row, not pending forever', async () => {
    const w = await world();
    const out = await sendWhatsAppMessage(
      w.staff,
      w.projectId,
      w.conversationId,
      { text: 'x', clientRequestId: randomUUID() },
      {
        enqueue: async () => {
          throw new Error('queue down');
        },
        now: () => now,
      },
    );
    expect(await rowOf(out.messageId)).toMatchObject({
      status: 'failed',
      error_code: 'unavailable',
    });
  });
});

describe('R8 send: receipts and echo', () => {
  it('status only moves forward, in any order and when repeated', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphOk('wamid.OUT_S');
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    const apply = (status: 'sent' | 'delivered' | 'read' | 'failed', code: number | null = null) =>
      withSystem(w.projectId, (tx) =>
        applyStatusTx(tx, w.projectId, { wamid: 'wamid.OUT_S', status, code }),
      );
    expect(await apply('read')).toBe(true);
    expect(await apply('delivered')).toBe(false);
    expect(await apply('sent')).toBe(false);
    expect(await apply('read')).toBe(false);
    expect(await apply('failed', 131026)).toBe(false); // a failure never overrides a read message
    expect((await rowOf(messageId))?.status).toBe('read');
  });

  it('a failed receipt records the mapped reason and ignores rows that are not crm rows', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphOk('wamid.OUT_F');
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    await withSystem(w.projectId, (tx) =>
      applyStatusTx(tx, w.projectId, { wamid: 'wamid.OUT_F', status: 'failed', code: 131047 }),
    );
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'window_closed' });
    const inbound = await db.query<{ wa: string }>(
      `select wa_message_id as wa from wa_messages where conversation_id = $1 and origin = 'customer'`,
      [w.conversationId],
    );
    const changed = await withSystem(w.projectId, (tx) =>
      applyStatusTx(tx, w.projectId, {
        wamid: inbound.rows[0]?.wa ?? '',
        status: 'read',
        code: null,
      }),
    );
    expect(changed).toBe(false);
  });

  it('an echo that lands before the wamid is stored merges into one row', async () => {
    const w = await world();
    const { messageId } = await send(w, 'echoed');
    // The Business app echo of the same message arrives first and creates its own row.
    await withSystem(w.projectId, (tx) =>
      recordMessageTx(tx, {
        projectId: w.projectId,
        numberId: w.numberId,
        waMessageId: 'wamid.OUT_E',
        direction: 'out',
        customerPhone: w.customer,
        ts: now.toISOString(),
        type: 'text',
        text: 'echoed',
        origin: 'app',
      }),
    );
    graphOk('wamid.OUT_E');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
    const rows = await db.query(
      `select origin from wa_messages where conversation_id = $1 and direction = 'out'`,
      [w.conversationId],
    );
    expect(rows.rows).toEqual([{ origin: 'crm' }]);
  });

  it('an echo that lands after the wamid is stored does not duplicate or change the row', async () => {
    const w = await world();
    const { messageId } = await send(w, 'late echo');
    graphOk('wamid.OUT_L');
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    await withSystem(w.projectId, (tx) =>
      recordMessageTx(tx, {
        projectId: w.projectId,
        numberId: w.numberId,
        waMessageId: 'wamid.OUT_L',
        direction: 'out',
        customerPhone: w.customer,
        ts: now.toISOString(),
        type: 'text',
        text: 'late echo',
        origin: 'app',
      }),
    );
    const rows = await db.query(
      `select origin, status from wa_messages where conversation_id = $1 and direction = 'out'`,
      [w.conversationId],
    );
    expect(rows.rows).toEqual([{ origin: 'crm', status: 'sent' }]);
  });
});

describe('R8 send: risks closed', () => {
  const receipt = (w: World, wamid: string, status: string, code?: number) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: w.wabaId,
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: w.phoneNumberId },
              statuses: [{ id: wamid, status, ...(code ? { errors: [{ code }] } : {}) }],
            },
          },
        ],
      },
    ],
  });
  const hooks = { receivedAt: new Date(), heartbeat: async () => undefined };

  it('a receipt that arrives before the id is stored is kept and applied when the id lands', async () => {
    const w = await world();
    const { messageId } = await send(w);
    // delivered and read arrive first (out of order), while the row still holds the placeholder id
    const early = withSystem(w.projectId, async (tx) => {
      await applyStatusTx(tx, w.projectId, {
        wamid: 'wamid.OUT_EARLY',
        status: 'read',
        code: null,
      });
      await applyStatusTx(tx, w.projectId, {
        wamid: 'wamid.OUT_EARLY',
        status: 'delivered',
        code: null,
      });
    });
    await early;
    graphOk('wamid.OUT_EARLY');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
    expect((await rowOf(messageId))?.status).toBe('read');
    const left = await db.query(
      `select 1 from wa_orphan_statuses where wa_message_id = 'wamid.OUT_EARLY'`,
    );
    expect(left.rows).toHaveLength(0);
  });

  it('an unrelated receipt is not kept when no staff reply is waiting', async () => {
    const w = await world();
    const changed = await withSystem(w.projectId, (tx) =>
      applyStatusTx(tx, w.projectId, { wamid: 'wamid.NOBODY', status: 'read', code: null }),
    );
    expect(changed).toBe(false);
    const left = await db.query(
      `select 1 from wa_orphan_statuses where wa_message_id = 'wamid.NOBODY'`,
    );
    expect(left.rows).toHaveLength(0);
  });

  it('a delivery receipt webhook moves the ticks through the real webhook path, and a failed one shows the reason', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphOk('wamid.OUT_WH');
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    const out = await processWhatsappPayload(receipt(w, 'wamid.OUT_WH', 'delivered'), hooks);
    expect(out.counts.statuses_applied).toBe(1);
    expect((await rowOf(messageId))?.status).toBe('delivered');
    // a repeat and an older receipt change nothing
    const again = await processWhatsappPayload(receipt(w, 'wamid.OUT_WH', 'sent'), hooks);
    expect(again.counts.statuses_applied).toBeUndefined();
    await processWhatsappPayload(receipt(w, 'wamid.OUT_WH', 'failed', 131056), hooks);
    expect((await rowOf(messageId))?.status).toBe('delivered'); // a failure never overrides delivered
  });

  it('the thread shows status and failure for a staff reply, to staff and to the client user', async () => {
    const w = await world();
    const { messageId } = await send(w, 'shown');
    graphFail(400, 131026);
    await deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
    // the client user is a member of this client (the thread read goes through row-level security)
    await db.query('insert into project_members (project_id, user_id) values ($1, $2)', [
      w.projectId,
      w.client.userId,
    ]);
    for (const session of [w.staff, w.client]) {
      const page = await getInboxThread(session, w.projectId, w.conversationId, {});
      const mine = page.messages.find((m) => m.id === messageId);
      expect(mine).toMatchObject({ origin: 'crm', status: 'failed', failure: 'not_on_whatsapp' });
      const theirs = page.messages.find((m) => m.origin === 'customer');
      expect(theirs?.status ?? null).toBeNull();
    }
  });

  it('a timeout is never resent by itself: failed as unconfirmed, then Retry sends once', async () => {
    const w = await world();
    const { messageId } = await send(w);
    let calls = 0;
    setGraphFetch(async () => {
      calls += 1;
      throw new Error('socket hang up');
    });
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('failed');
    expect(calls).toBe(1);
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
    // the queue running the job again does not send either
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 1, deps)).toBe('skipped');
    expect(calls).toBe(1);
    await retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now });
    graphOk('wamid.OUT_AFTER_DOUBT');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('sent');
  });

  it('a crash after the call (marker left behind) fails as unconfirmed instead of sending twice', async () => {
    const w = await world();
    const { messageId } = await send(w);
    await db.query(`update wa_messages set error_code = 'sending' where id = $1`, [messageId]);
    let calls = 0;
    setGraphFetch(async () => {
      calls += 1;
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), { status: 200 });
    });
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 1, deps)).toBe('failed');
    expect(calls).toBe(0);
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
  });

  it('a refusal from Meta (503) clears the marker so the queue retry does send', async () => {
    const w = await world();
    const { messageId } = await send(w);
    graphFail(503, 0);
    await expect(deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).rejects.toThrow();
    expect((await rowOf(messageId))?.error_code).toBeNull();
    graphOk('wamid.OUT_AFTER_503');
    expect(await deliverMessage({ messageId, projectId: w.projectId }, 1, deps)).toBe('sent');
  });

  it('a success status with a body that cannot be read is never resent: failed as unconfirmed', async () => {
    for (const body of ['{"unexpected":true}', 'not json', '']) {
      const w = await world();
      const { messageId } = await send(w);
      let calls = 0;
      setGraphFetch(async () => {
        calls += 1;
        return new Response(body, { status: 200 });
      });
      // first attempt of four: before the fix this was "transient" and the queue sent it again
      expect(await deliverMessage({ messageId, projectId: w.projectId }, 0, deps)).toBe('failed');
      expect(await deliverMessage({ messageId, projectId: w.projectId }, 1, deps)).toBe('skipped');
      expect(calls).toBe(1);
      expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
    }
  });

  it('mayHaveSent: only a reply that left and got no refusal counts as maybe sent', () => {
    const e = (status: number | null, notSent = false) =>
      new GraphError('unavailable', { status, notSent });
    expect(mayHaveSent(e(null))).toBe(true); // timeout, network
    expect(mayHaveSent(e(200))).toBe(true); // accepted, body unreadable
    expect(mayHaveSent(e(null, true))).toBe(false); // circuit open: never left
    expect(mayHaveSent(e(503))).toBe(false);
    expect(mayHaveSent(new GraphError('rejected', { status: 400, code: 131026 }))).toBe(false);
  });

  it('a worker without Meta settings leaves the row failed with Retry, not pending', async () => {
    const w = await world();
    const { messageId } = await send(w);
    let calls = 0;
    setGraphFetch(async () => {
      calls += 1;
      return new Response('{}', { status: 200 });
    });
    expect(
      await deliverMessage({ messageId, projectId: w.projectId }, 0, { meta: null, ring }),
    ).toBe('not_configured');
    expect(calls).toBe(0);
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unavailable' });
  });

  it('the last attempt breaking outside Meta closes the row (unconfirmed once the call may have gone out)', async () => {
    const w = await world();
    const { messageId } = await send(w);
    // A crash after the call left the marker: the job handler on its last attempt closes the row.
    await db.query(`update wa_messages set error_code = 'sending' where id = $1`, [messageId]);
    expect(await closeStuckSend(w.projectId, messageId)).toBe(true);
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
    // not pending any more: a second close does nothing and writes no second audit row
    expect(await closeStuckSend(w.projectId, messageId)).toBe(false);
    const audits = await db.query(
      `select 1 from audit_log where entity_id = $1 and action = 'whatsapp.message_failed'`,
      [messageId],
    );
    expect(audits.rowCount).toBe(1);
  });

  it('the sweep closes replies whose job was lost, and leaves fresh ones alone', async () => {
    const w = await world();
    // `send` stamps status_at = now (the fake clock): lost before the enqueue, never claimed.
    const lost = (await send(w, 'lost')).messageId;
    const claimed = (await send(w, 'claimed')).messageId;
    await db.query(`update wa_messages set error_code = 'sending' where id = $1`, [claimed]);
    const fresh = (await send(w, 'fresh', randomUUID(), new Date(now.getTime() + 10 * 60_000)))
      .messageId;
    const at = new Date(now.getTime() + STUCK_SEND_AFTER_MS + 60_000);
    expect((await sweepStuckSends({ now: at })).closed).toBeGreaterThanOrEqual(2);
    expect(await rowOf(lost)).toMatchObject({ status: 'failed', error_code: 'unavailable' });
    expect(await rowOf(claimed)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
    expect(await rowOf(fresh)).toMatchObject({ status: 'pending' });
    // Retry works on a swept row
    await retryWhatsAppMessage(w.staff, w.projectId, lost, { ...noQueue, now: () => now });
    expect(await rowOf(lost)).toMatchObject({ status: 'pending', error_code: null });
  });

  it('an echo insert still in flight when the id is stored waits, then merges: one row, sent', async () => {
    const w = await world();
    const { messageId } = await send(w, 'racing');
    // The echo's transaction holds the contact lock and has inserted its row, but has not committed yet.
    const echo = rawClient();
    await echo.connect();
    try {
      await echo.query('begin');
      await echo.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `contact:${w.projectId}:${w.customer}`,
      ]);
      await echo.query(
        `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
         values ($1, $2, 'wamid.OUT_RACE', 'out', 'app', 'text', 'racing', now())`,
        [w.projectId, w.conversationId],
      );
      graphOk('wamid.OUT_RACE');
      const delivering = deliverMessage({ messageId, projectId: w.projectId }, 0, deps);
      // give the job time to reach the lock; it must wait, not fail on the unique id
      await new Promise((r) => setTimeout(r, 300));
      await echo.query('commit');
      expect(await delivering).toBe('sent');
    } finally {
      await echo.end();
    }
    expect(await rowOf(messageId)).toMatchObject({ status: 'sent', wa: 'wamid.OUT_RACE' });
    const rows = await db.query(
      `select origin from wa_messages where conversation_id = $1 and direction = 'out'`,
      [w.conversationId],
    );
    expect(rows.rows).toEqual([{ origin: 'crm' }]);
  });

  it('sends are rate limited per user (31st in a minute is refused)', async () => {
    const w = await world();
    let refused: unknown;
    for (let i = 0; i < 31; i++) {
      try {
        await send(w, `m${i}`);
      } catch (e) {
        refused = e;
      }
    }
    expect(refused).toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('R8 send: pure parts', () => {
  it('maps Meta codes to reasons and knows which can be retried', () => {
    expect(failureOf(131047)).toBe('window_closed');
    expect(failureOf(131026)).toBe('not_on_whatsapp');
    expect(failureOf(131056)).toBe('rate_limit');
    expect(failureOf(131048)).toBe('quality_limit');
    expect(failureOf(999999)).toBe('unknown');
    expect(isRetryable('rate_limit')).toBe(true);
    expect(isRetryable('window_closed')).toBe(false);
  });

  it('parses statuses and skips bad items', () => {
    const out = parseStatuses({
      statuses: [
        { id: 'w1', status: 'delivered' },
        { id: 'w2', status: 'failed', errors: [{ code: 131047 }] },
        { id: 'w3', status: 'weird' },
        'nope',
        { status: 'read' },
      ],
    });
    expect(out).toEqual([
      { wamid: 'w1', status: 'delivered', code: null },
      { wamid: 'w2', status: 'failed', code: 131047 },
    ]);
  });
});
