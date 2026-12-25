import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { waFixtureJson } from '../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { makeWebhookProcess } from '../../worker/jobs/webhook-process.ts';
import { queueOfPayload } from './queue-of.ts';
import { sweepUnprocessed } from './sweep.ts';

const db = rawClient();
beforeAll(() => db.connect());
afterAll(async () => {
  await db.end();
  await getPool().end();
});

const cases = [
  ['history-chunk-1', 'wa.history.process'],
  ['history-media-followup', 'wa.history.process'],
  ['messages-text', 'webhook.process'],
] as const;

describe('the queue of a stored delivery', () => {
  it.each(cases)('%s goes to %s', (name, queue) => {
    expect(queueOfPayload(waFixtureJson(name))).toBe(queue);
  });

  it('keeps leads and malformed bodies on webhook.process', () => {
    const page = { object: 'page', entry: [{ changes: [{ field: 'history' }] }] };
    for (const body of [
      page,
      null,
      'x',
      {},
      { object: 'whatsapp_business_account', entry: [null] },
    ])
      expect(queueOfPayload(body)).toBe('webhook.process');
  });

  it('the sweep re-queues each row on the same queue the route would use', async () => {
    const ids: string[] = [];
    for (const [name] of cases) {
      const id = randomUUID();
      ids.push(id);
      // Older than anything another file left behind, so the batch limit cannot hide these rows.
      await db.query(
        `insert into webhook_events (id, provider, external_id, payload, received_at)
         values ($1, 'meta', $2, $3, now() - interval '400 days')`,
        [id, randomUUID(), JSON.stringify(waFixtureJson(name))],
      );
    }
    const sent = new Map<string, string>();
    await sweepUnprocessed(new Date(), (async (name: string, d: { webhookEventId: string }) => {
      sent.set(d.webhookEventId, name);
      return 'job';
    }) as never);
    await db.query('delete from webhook_events where id = any($1::uuid[])', [ids]);
    expect(ids.map((id) => sent.get(id))).toEqual(cases.map(([, queue]) => queue));
  });

  const insert = async (name: string, claimedMinAgo: number | null = null) => {
    const id = randomUUID();
    await db.query(
      `insert into webhook_events (id, provider, external_id, payload, received_at, claimed_at)
       values ($1, 'meta', $2, $3, now() - interval '400 days', now() - make_interval(mins => $4::int))`,
      [id, randomUUID(), JSON.stringify(waFixtureJson(name)), claimedMinAgo],
    );
    return id;
  };

  it('webhook.process hands a history row over, wa.history.process does the work, live rows stay', async () => {
    const history = await insert('history-chunk-1');
    const live = await insert('messages-text');
    const work = vi.fn(async () => ({ status: 'processed' as const, error: null, counts: {} }));
    const forward = vi.fn(async () => 'job');
    const job = { id: 'j', retryCount: 0 };
    const liveQueue = makeWebhookProcess(undefined, work, forward);
    await liveQueue({ webhookEventId: history }, job);
    expect(forward.mock.calls).toEqual([[history]]);
    expect(work).not.toHaveBeenCalled();
    await liveQueue({ webhookEventId: live }, job);
    expect(work.mock.calls).toEqual([[live]]);
    await makeWebhookProcess(undefined, work)({ webhookEventId: history }, job);
    expect(work).toHaveBeenLastCalledWith(history);
    expect(forward).toHaveBeenCalledTimes(1);
    await db.query('delete from webhook_events where id = any($1::uuid[])', [[history, live]]);
  });

  it('the sweep leaves waiting history rows alone while an import runs, and picks them once it stops', async () => {
    const running = await insert('history-chunk-1', 1);
    const waiting = await insert('history-chunk-2');
    const live = await insert('messages-text');
    const sweep = async () => {
      const sent: string[] = [];
      await sweepUnprocessed(new Date(), (async (_n: string, d: { webhookEventId: string }) => {
        sent.push(d.webhookEventId);
        return 'job';
      }) as never);
      return sent;
    };
    const during = await sweep();
    expect(during).toContain(live);
    expect(during).not.toContain(waiting);
    const { rows } = await db.query<{ n: number }>(
      'select sweep_count as n from webhook_events where id = $1',
      [waiting],
    );
    expect(rows[0]?.n).toBe(0);
    await db.query(
      `update webhook_events set claimed_at = now() - interval '16 minutes' where id = $1`,
      [running],
    );
    expect(await sweep()).toContain(waiting);
    await db.query('delete from webhook_events where id = any($1::uuid[])', [
      [running, waiting, live],
    ]);
  });
});
