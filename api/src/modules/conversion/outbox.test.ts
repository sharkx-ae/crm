import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { changeStatus } from '../leads/status.ts';
import { enqueuePendingConversions, sweepConversions } from './outbox.ts';

// F11a: how a pending row reaches the queue. A fake clock and a recording `enqueue`; no pg-boss here.

const db = rawClient();
type Sent = {
  name: string;
  data: { conversionEventId: string; projectId: string };
  opts: Record<string, unknown>;
};
const recorder = () => {
  const sent: Sent[] = [];
  const send = (async (name: string, data: Sent['data'], opts: Record<string, unknown> = {}) => {
    sent.push({ name, data, opts });
    return 'job';
  }) as never;
  return { sent, send };
};

beforeAll(async () => {
  await db.connect();
});
afterAll(async () => {
  await db.end();
  await getPool().end();
});

async function client() {
  const projectId = randomUUID();
  await db.query('insert into projects (id, name) values ($1, $2)', [
    projectId,
    `F11a ${projectId}`,
  ]);
  const contact = await db.query(
    "insert into contacts (project_id, name, phone_e164) values ($1,'Fake',$2) returning id",
    [projectId, `+9715${Math.floor(1e7 + Math.random() * 9e7)}`],
  );
  const lead = await db.query(
    "insert into leads (project_id, contact_id, source) values ($1,$2,'website') returning id",
    [projectId, contact.rows[0].id],
  );
  return { projectId, leadId: lead.rows[0].id as string };
}
const addRow = async (
  c: { projectId: string; leadId: string },
  seq: number,
  o: { state?: string; createdAt: string; lastAttemptAt?: string; platform?: string },
) =>
  (
    await db.query(
      'insert into conversion_events (project_id, lead_id, status, status_seq, platform, state, created_at, last_attempt_at) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
      [
        c.projectId,
        c.leadId,
        'mql',
        seq,
        o.platform ?? 'meta',
        o.state ?? 'pending',
        o.createdAt,
        o.lastAttemptAt ?? null,
      ],
    )
  ).rows[0].id as string;

describe('after the status change commits', () => {
  it('queues one conversion.send per new pending row (Meta and Google), keyed by the row id', async () => {
    const c = await client();
    await db.query(
      "insert into conversion_mappings (project_id, status, meta_event, google_event) values ($1,'mql','Lead','lead_qualified')",
      [c.projectId],
    );
    await withSystem(c.projectId, (tx) =>
      changeStatus(tx, c.leadId, 'mql', undefined, { kind: 'user', id: randomUUID() }),
    );
    const { sent, send } = recorder();
    expect(await enqueuePendingConversions(c.projectId, c.leadId, 1, send)).toBe(2);
    const rows = await db.query('select id from conversion_events where lead_id = $1', [c.leadId]);
    expect(rows.rows).toHaveLength(2);
    expect(sent).toHaveLength(2);
    for (const r of rows.rows) {
      expect(sent).toContainEqual({
        name: 'conversion.send',
        data: { conversionEventId: r.id, projectId: c.projectId },
        opts: { singletonKey: r.id, singletonSeconds: 30 },
      });
    }
  });

  it('never throws when the queue is down: the sweep recovers the row', async () => {
    const c = await client();
    await addRow(c, 1, { createdAt: new Date().toISOString() });
    const down = (async () => {
      throw new Error('queue down');
    }) as never;
    expect(await enqueuePendingConversions(c.projectId, c.leadId, 1, down)).toBe(0);
  });
});

describe('the minute sweep', () => {
  it('re-queues a pending row older than 30 s and a retrying row silent for 30 min, nothing else', async () => {
    const c = await client();
    const now = new Date('2026-11-29T12:00:00Z');
    const iso = (s: number) => new Date(now.getTime() - s * 1000).toISOString();
    const stale = await addRow(c, 1, { createdAt: iso(45) });
    await addRow(c, 2, { createdAt: iso(10) }); // too young: its own enqueue is probably still running
    const lost = await addRow(c, 3, {
      state: 'retrying',
      createdAt: iso(4000),
      lastAttemptAt: iso(2400),
    });
    await addRow(c, 4, { state: 'retrying', createdAt: iso(4000), lastAttemptAt: iso(300) }); // normal backoff
    await addRow(c, 5, { state: 'sent', createdAt: iso(4000) });
    await addRow(c, 6, { state: 'failed', createdAt: iso(4000) });
    await addRow(c, 7, { state: 'skipped', createdAt: iso(4000) });
    const google = await addRow(c, 8, { createdAt: iso(4000), platform: 'google' });
    const { sent, send } = recorder();
    const out = await sweepConversions({ now, send });
    const mine = sent
      .filter((s) => s.data.projectId === c.projectId)
      .map((s) => s.data.conversionEventId);
    expect(mine.sort()).toEqual([stale, lost, google].sort());
    expect(out.requeued).toBeGreaterThanOrEqual(3);
    // a worker that stays down must not collect a job a minute for the same row
    expect(sent.find((s) => s.data.conversionEventId === stale)?.opts).toEqual({
      singletonKey: `${stale}:sweep`,
      singletonSeconds: 300,
    });
  });
});
