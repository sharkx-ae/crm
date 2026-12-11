import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { enqueue as realEnqueue, stopQueue } from '../../lib/queue/index.ts';
import { MAX_SWEEPS, sweepUnprocessed } from './sweep.ts';

// F3b T7 (plan §9.3 "Sweep"). Rows are inserted with explicit ages; assertions look at the rows of each test only, because
// other test files leave their own unprocessed rows in the shared test database.
const db = rawClient();
const made: string[] = [];
beforeAll(() => db.connect());
afterEach(async () => {
  if (made.length)
    await db.query('delete from webhook_events where id = any($1::uuid[])', [made.splice(0)]);
});
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type Opts = {
  ageMin?: number;
  leaseMinAgo?: number | null;
  sweptMinAgo?: number | null;
  sweepCount?: number;
  processed?: boolean;
  provider?: string;
};
async function row(o: Opts = {}): Promise<string> {
  const id = randomUUID();
  made.push(id);
  await db.query(
    `insert into webhook_events (id, provider, external_id, payload, received_at, claimed_at, swept_at, sweep_count, processed_at)
     values ($1, $2, $3, '{}',
       now() - make_interval(mins => $4),
       case when $5::int is null then null else now() - make_interval(mins => $5::int) end,
       case when $6::int is null then null else now() - make_interval(mins => $6::int) end,
       $7,
       case when $8 then now() else null end)`,
    [
      id,
      o.provider ?? 'meta',
      randomUUID(),
      o.ageMin ?? 11,
      o.leaseMinAgo ?? null,
      o.sweptMinAgo ?? null,
      o.sweepCount ?? 0,
      o.processed ?? false,
    ],
  );
  return id;
}
const stateOf = async (id: string) =>
  (
    await db.query<{ swept: boolean; sweep_count: number }>(
      'select swept_at is not null as swept, sweep_count from webhook_events where id = $1',
      [id],
    )
  ).rows[0];

type Call = { id: string; key: string | undefined };
/** An enqueue that records what the sweep asked for. */
function recorder() {
  const calls: Call[] = [];
  const fn = vi.fn(
    async (_name: string, data: { webhookEventId: string }, opts?: { singletonKey?: string }) => {
      calls.push({ id: data.webhookEventId, key: opts?.singletonKey });
      return 'job';
    },
  );
  return { calls, fn: fn as never };
}
const asked = (calls: Call[], id: string) => calls.filter((c) => c.id === id);

describe('sweepUnprocessed', () => {
  it('re-queues a row that is 11 minutes old and unleased, once, with a key of its own sweep generation', async () => {
    const id = await row();
    const r = recorder();
    const out = await sweepUnprocessed(new Date(), r.fn);
    expect(out.requeued).toBeGreaterThanOrEqual(1);
    expect(asked(r.calls, id)).toEqual([{ id, key: `${id}:s1` }]);
    expect(await stateOf(id)).toEqual({ swept: true, sweep_count: 1 });

    // immediately again: swept a moment ago, so untouched
    const again = recorder();
    await sweepUnprocessed(new Date(), again.fn);
    expect(asked(again.calls, id)).toEqual([]);
    expect((await stateOf(id))?.sweep_count).toBe(1);
  });

  it('leaves a row alone that is only 5 minutes old (its job is probably still queued)', async () => {
    const id = await row({ ageMin: 5 });
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, id)).toEqual([]);
    expect((await stateOf(id))?.sweep_count).toBe(0);
  });

  it('leaves a row with a live lease alone, and takes one whose lease expired (a crash)', async () => {
    const live = await row({ leaseMinAgo: 1 });
    const dead = await row({ leaseMinAgo: 20 });
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, live)).toEqual([]);
    expect(asked(r.calls, dead)).toHaveLength(1);
  });

  it('waits 30 minutes between sweeps of one row, then uses the next generation key', async () => {
    const recent = await row({ sweptMinAgo: 10, sweepCount: 1 });
    const due = await row({ sweptMinAgo: 31, sweepCount: 1 });
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, recent)).toEqual([]);
    expect(asked(r.calls, due)).toEqual([{ id: due, key: `${due}:s2` }]);
    expect((await stateOf(due))?.sweep_count).toBe(2);
  });

  it('never touches a processed row or another provider', async () => {
    const done = await row({ processed: true });
    const other = await row({ provider: 'linkedin' }); // a provider `webhook.process` does not consume
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, done)).toEqual([]);
    expect(asked(r.calls, other)).toEqual([]);
  });

  it('F9a T9: also re-queues an unprocessed google, tiktok and snapchat row, each with its own sweep key', async () => {
    const google = await row({ provider: 'google' });
    const tiktok = await row({ provider: 'tiktok' });
    const snapchat = await row({ provider: 'snapchat' });
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, google)).toEqual([{ id: google, key: `${google}:s1` }]);
    expect(asked(r.calls, tiktok)).toEqual([{ id: tiktok, key: `${tiktok}:s1` }]);
    expect(asked(r.calls, snapchat)).toEqual([{ id: snapchat, key: `${snapchat}:s1` }]);
    expect(await stateOf(tiktok)).toEqual({ swept: true, sweep_count: 1 });
    expect(await stateOf(snapchat)).toEqual({ swept: true, sweep_count: 1 });
  });

  it('F9a T9: a stuck tiktok or google row counts in the stuck alert', async () => {
    await row({ provider: 'tiktok', sweepCount: MAX_SWEEPS });
    const base = await sweepUnprocessed(new Date(), recorder().fn);
    await row({ provider: 'google', sweepCount: MAX_SWEEPS });
    const more = await sweepUnprocessed(new Date(), recorder().fn);
    expect(base.stuck).toBeGreaterThanOrEqual(1);
    expect(more.stuck).toBe(base.stuck + 1);
  });

  it('gives up re-queueing a row after the sweep limit, and alerts once per run with a count only', async () => {
    const stuck = await row({ sweepCount: MAX_SWEEPS });
    const r = recorder();
    const before = (
      await db.query<{ n: string }>(
        `select count(*) as n from error_log where fingerprint = 'webhook.sweep:stuck'`,
      )
    ).rows[0]?.n;
    const out = await sweepUnprocessed(new Date(), r.fn);
    expect(asked(r.calls, stuck)).toEqual([]);
    expect(out.stuck).toBeGreaterThanOrEqual(1);
    const logged = await db.query<{ message: string; context: Record<string, unknown> }>(
      `select message, context from error_log where fingerprint = 'webhook.sweep:stuck' order by created_at desc limit 1`,
    );
    expect(Number(before) + 1).toBe(
      Number(
        (
          await db.query<{ n: string }>(
            `select count(*) as n from error_log where fingerprint = 'webhook.sweep:stuck'`,
          )
        ).rows[0]?.n,
      ),
    );
    expect(logged.rows[0]?.context.count).toBe(out.stuck);
    // the alert says WHICH provider is stuck, as counts only
    const by = logged.rows[0]?.context.byProvider as Record<string, number>;
    expect(Object.values(by).reduce((a, b) => a + b, 0)).toBe(out.stuck);
    expect(by.meta).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(logged.rows[0])).not.toContain(stuck); // no row id in the alert
    // still there, unprocessed: nothing is lost
    expect((await stateOf(stuck))?.sweep_count).toBe(MAX_SWEEPS);
  });

  it('takes the oldest 100 rows of a run', async () => {
    const old: string[] = [];
    for (let i = 0; i < 120; i++) old.push(await row({ ageMin: 60 * 24 * 40 }));
    const r = recorder();
    await sweepUnprocessed(new Date(), r.fn);
    const taken = old.filter((id) => asked(r.calls, id).length > 0);
    expect(r.calls.length).toBeLessThanOrEqual(100);
    expect(taken.length).toBeGreaterThan(0);
    expect(taken.length).toBeLessThanOrEqual(100);
  });

  it('one failed send does not stop the others, and the row is retried by the next generation', async () => {
    const a = await row();
    const b = await row();
    const calls: string[] = [];
    const flaky = vi.fn(async (_n: string, data: { webhookEventId: string }) => {
      if (data.webhookEventId === a) throw new Error('queue down');
      calls.push(data.webhookEventId);
      return 'job';
    });
    const out = await sweepUnprocessed(new Date(), flaky as never);
    expect(out.failed).toBeGreaterThanOrEqual(1);
    expect(calls).toContain(b);
    expect((await stateOf(a))?.sweep_count).toBe(1); // marked, so it waits 30 minutes before generation 2
  });

  it('recovers a row whose retry inside the same hour got null from pg-boss (the singleton bucket)', async () => {
    const id = await row();
    // The route queued it once with the row id as the key; the job later failed or vanished. A second send with the same
    // key inside the hour is swallowed.
    const first = await realEnqueue(
      'webhook.process',
      { webhookEventId: id },
      { singletonKey: id },
    );
    const second = await realEnqueue(
      'webhook.process',
      { webhookEventId: id },
      { singletonKey: id },
    );
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    // The sweep's key is per generation, so it gets through.
    const results: (string | null)[] = [];
    await sweepUnprocessed(new Date(), (async (...args: Parameters<typeof realEnqueue>) => {
      const r = await realEnqueue(...args);
      if ((args[1] as { webhookEventId: string }).webhookEventId === id) results.push(r);
      return r;
    }) as never);
    expect(results).toHaveLength(1);
    expect(results[0]).not.toBeNull();
  });
});
