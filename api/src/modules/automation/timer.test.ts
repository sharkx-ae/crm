import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { leads } from '../leads/schema.ts';
import { DEFAULT_BUSINESS_HOURS, projects } from '../projects/schema.ts';
import { localToUtc } from '../tasks/time.ts';
import { waConversations, waMessages, waNumbers } from '../whatsapp/schema.ts';
import { nextFireAt } from './hours.ts';
import { automationRules } from './schema.ts';
import {
  cancelNoReply,
  cancelUnreviewed,
  onLiveMessage,
  processTimer,
  scheduleNoReply,
  scheduleUnreviewed,
} from './timer.ts';

// F12 no-reply timer. `now` is passed in. Dubai, Mon–Fri 09:00–18:00, N = 15.
// Friday 27 Nov 2026 17:50 → Monday 30 Nov 09:05.

const ZONE = 'Asia/Dubai';
const since = new Date('2026-11-27T13:50:00.000Z'); // 17:50 in Dubai
const fire = nextFireAt(since, 15, DEFAULT_BUSINESS_HOURS, ZONE);

let projectId: string;
let managerId: string;
let clientId: string;
const db = rawClient();
let phoneSeq = 0;

beforeAll(async () => {
  await db.connect();
  projectId = randomUUID();
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: 'Acme Realty', city: 'Dubai' });
  });
  const manager = await seedUser({ role: 'manager' });
  managerId = manager.id;
  const client = await seedUser({ role: 'client', projectId });
  clientId = client.id;
});

afterAll(async () => {
  await db.end();
  await getPool().end();
});

const phone = () => `+97150${String(++phoneSeq).padStart(7, '0')}`;

async function makeLead(over: { ownerId?: string | null; isTest?: boolean } = {}) {
  const ownerId = over.ownerId === undefined ? managerId : over.ownerId;
  const contactPhone = phone();
  return withSystem(projectId, async (tx) => {
    const [contact] = await tx
      .insert(contacts)
      .values({ projectId, phoneE164: contactPhone, name: 'Sara' })
      .returning({ id: contacts.id });
    if (!contact) throw new Error('contact');
    const [lead] = await tx
      .insert(leads)
      .values({
        projectId,
        contactId: contact.id,
        source: 'whatsapp',
        ownerId,
        isTest: over.isTest ?? false,
      })
      .returning({ id: leads.id });
    if (!lead) throw new Error('lead');
    return { leadId: lead.id, contactId: contact.id, phone: contactPhone };
  });
}

async function outbound(
  contactId: string,
  ts: Date,
  origin: 'app' | 'history' | 'customer',
  direction: 'in' | 'out',
) {
  await withSystem(projectId, async (tx) => {
    const [number] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${String(Math.floor(1e7 + Math.random() * 9e7))}`,
        phoneNumberId: `pn-${randomUUID()}`,
        wabaId: `waba-${randomUUID()}`,
      })
      .returning({ id: waNumbers.id });
    if (!number) throw new Error('number');
    const [conversation] = await tx
      .insert(waConversations)
      .values({ projectId, numberId: number.id, contactId, lastOutboundAt: ts, lastInboundAt: ts })
      .returning({ id: waConversations.id });
    if (!conversation) throw new Error('conversation');
    await tx.insert(waMessages).values({
      projectId,
      conversationId: conversation.id,
      waMessageId: `wamid.${randomUUID()}`,
      direction,
      origin,
      ts,
    });
  });
}

const payload = (leadId: string) => ({
  projectId,
  leadId,
  since: since.toISOString(),
  kind: 'no_reply' as const,
});

const sendOf = () => vi.fn(async (_name: string, _data: unknown, _opts?: unknown) => 'job-id');

const bells = async (leadId: string, userId: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        "select count(*) n from notifications where ref_id = $1 and user_id = $2 and kind = 'no_reply'",
        [leadId, userId],
      )
    ).rows[0]?.n,
  );

const audits = async () =>
  Number(
    (
      await db.query<{ n: string }>('select count(*) n from audit_log where project_id = $1', [
        projectId,
      ])
    ).rows[0]?.n,
  );

describe('scheduleNoReply', () => {
  it('queues one job at nextFireAt for a live lead', async () => {
    const lead = await makeLead();
    const send = sendOf();
    const start = await scheduleNoReply({ projectId, leadId: lead.leadId, since }, { send });
    expect(start?.toISOString()).toBe(fire.toISOString());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toBe('automation.timer');
    expect(send.mock.calls[0]?.[1]).toEqual(payload(lead.leadId));
    expect(send.mock.calls[0]?.[2]).toMatchObject({
      startAfter: fire,
      singletonKey: `no-reply:${lead.leadId}:${since.toISOString()}`,
    });
  });

  it('a test lead queues nothing', async () => {
    const lead = await makeLead({ isTest: true });
    const send = sendOf();
    expect(await scheduleNoReply({ projectId, leadId: lead.leadId, since }, { send })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the queued instant after the hours change', async () => {
    const lead = await makeLead();
    const send = sendOf();
    const start = await scheduleNoReply({ projectId, leadId: lead.leadId, since }, { send });
    const closed = DEFAULT_BUSINESS_HOURS.map((d) => ({ ...d, open: false }));
    try {
      await db.query('update projects set business_hours = $2::jsonb where id = $1', [
        projectId,
        JSON.stringify(closed),
      ]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(start?.toISOString()).toBe(fire.toISOString());
    } finally {
      await db.query('update projects set business_hours = $2::jsonb where id = $1', [
        projectId,
        JSON.stringify(DEFAULT_BUSINESS_HOURS),
      ]);
    }
  });
});

describe('processTimer', () => {
  // The queue holds the job until startAfter. The handler does not recompute that instant:
  // a later edit to the hours or the window must not swallow an alert already queued.
  const run = (leadId: string, send = sendOf()) =>
    processTimer(payload(leadId), { appUrl: 'https://app.test', send });

  it('still alerts at the queued instant after every day is closed', async () => {
    const lead = await makeLead();
    const send = sendOf();
    const closed = DEFAULT_BUSINESS_HOURS.map((d) => ({ ...d, open: false }));
    try {
      await db.query('update projects set business_hours = $2::jsonb where id = $1', [
        projectId,
        JSON.stringify(closed),
      ]);
      expect(await run(lead.leadId, send)).toBe('sent');
      expect(await bells(lead.leadId, managerId)).toBe(1);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      await db.query('update projects set business_hours = $2::jsonb where id = $1', [
        projectId,
        JSON.stringify(DEFAULT_BUSINESS_HOURS),
      ]);
    }
  });

  it('still alerts at the queued instant after the reply window is lengthened', async () => {
    const lead = await makeLead();
    const send = sendOf();
    try {
      await db.query('update projects set first_reply_minutes = 240 where id = $1', [projectId]);
      // Called at the instant queued for a 15-minute window, after the window was raised to 240.
      const deps = { now: fire, appUrl: 'https://app.test', send };
      expect(await processTimer(payload(lead.leadId), deps)).toBe('sent');
      expect(await bells(lead.leadId, managerId)).toBe(1);
    } finally {
      await db.query('update projects set first_reply_minutes = 15 where id = $1', [projectId]);
    }
  });

  it('at the instant: one bell for the owner, one no-reply email, no audit, nothing for the client', async () => {
    const lead = await makeLead();
    const send = sendOf();
    const before = await audits();
    expect(await run(lead.leadId, send)).toBe('sent');
    expect(await bells(lead.leadId, managerId)).toBe(1);
    expect(await bells(lead.leadId, clientId)).toBe(0);
    expect(await audits()).toBe(before);
    expect(send).toHaveBeenCalledTimes(1);
    const [, body, opts] = send.mock.calls[0] as unknown as [
      string,
      { template: string; data: Record<string, string>; to: string },
      { singletonKey: string; singletonSeconds: number },
    ];
    expect(body.template).toBe('no_reply');
    expect(Object.keys(body.data).sort()).toEqual(['clientName', 'link']);
    expect(body.data.clientName).toBe('Acme Realty');
    expect(body.data.link).toBe(`https://app.test/p/${projectId}/leads?lead=${lead.leadId}`);
    expect(JSON.stringify(body)).not.toContain(lead.phone);
    expect(opts).toMatchObject({
      singletonKey: `no-reply-email:${lead.leadId}:${since.toISOString()}:${managerId}`,
      singletonSeconds: 86_400,
    });
  });

  it('a second run adds no bell and reuses the email key', async () => {
    const lead = await makeLead();
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('sent');
    expect(await run(lead.leadId, send)).toBe('already_sent');
    expect(await bells(lead.leadId, managerId)).toBe(1);
    const keys = send.mock.calls.map(
      (call) => (call as unknown as [string, unknown, { singletonKey: string }])[2].singletonKey,
    );
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
  });

  it('an outbound before the instant sends nothing, even if the job is still queued', async () => {
    const lead = await makeLead();
    await outbound(lead.contactId, new Date(since.getTime() + 60_000), 'app', 'out');
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('replied');
    expect(await bells(lead.leadId, managerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('a history outbound is not a reply', async () => {
    const lead = await makeLead();
    await outbound(lead.contactId, new Date(since.getTime() + 60_000), 'history', 'out');
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('sent');
    expect(await bells(lead.leadId, managerId)).toBe(1);
  });

  it('a newer inbound supersedes the old job', async () => {
    const lead = await makeLead();
    await outbound(lead.contactId, new Date(since.getTime() + 60_000), 'customer', 'in');
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('superseded');
    expect(await bells(lead.leadId, managerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('no owner sends nothing', async () => {
    const lead = await makeLead({ ownerId: null });
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('no_owner');
    expect(await bells(lead.leadId, managerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('a disabled owner sends nothing', async () => {
    const owner = await seedUser({ role: 'manager', status: 'disabled' });
    const lead = await makeLead({ ownerId: owner.id });
    const send = sendOf();
    expect(await run(lead.leadId, send)).toBe('no_owner');
    expect(await bells(lead.leadId, owner.id)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('cancelNoReply', () => {
  it('cancels only the waiting no-reply job for that lead', async () => {
    const cancel = vi.fn(async () => undefined);
    const leadId = randomUUID();
    await cancelNoReply(leadId, {
      queue: {
        findJobs: async () => [
          { id: 'keep', data: { kind: 'unreviewed' } },
          { id: 'drop', data: { kind: 'no_reply' } },
        ],
        cancel,
      },
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('automation.timer', ['drop']);
  });
});

describe('no-reply rules', () => {
  async function addRule() {
    const id = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id,
        projectId,
        trigger: 'no_reply',
        conditions: { minutes: 15 },
        actions: [{ kind: 'notify' }],
      }),
    );
    return id;
  }

  const countOf = async (id: string) => {
    const [row] = await withSystem(projectId, (tx) =>
      tx
        .select({ runCount: automationRules.runCount })
        .from(automationRules)
        .where(eq(automationRules.id, id)),
    );
    return row?.runCount;
  };

  it('a live inbound queues the rule beside the built-in alert', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    const send = sendOf();
    await onLiveMessage(
      { projectId, leadId: lead.leadId, direction: 'in', origin: 'customer', ts: since },
      { send },
    );
    expect(send).toHaveBeenCalledTimes(2);
    const ruleCall = send.mock.calls.find((call) => {
      const data = call[1] as { ruleId?: string };
      return data.ruleId === ruleId;
    });
    expect(ruleCall?.[0]).toBe('automation.timer');
    expect(ruleCall?.[2]).toMatchObject({
      startAfter: fire,
      singletonKey: `no-reply-rule:${lead.leadId}:${ruleId}:${since.toISOString()}`,
    });
  });

  it('the rule timer runs that rule and does not send the built-in alert', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    const send = sendOf();
    expect(
      await processTimer(
        { ...payload(lead.leadId), ruleId },
        { appUrl: 'https://app.test', send, now: fire },
      ),
    ).toBe('sent');
    expect(await bells(lead.leadId, managerId)).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(await countOf(ruleId)).toBe(1);
    const ruleBells = Number(
      (
        await db.query<{ n: string }>(
          "select count(*) n from notifications where ref_id = $1 and kind = 'rule'",
          [lead.leadId],
        )
      ).rows[0]?.n,
    );
    expect(ruleBells).toBe(1);
  });

  it('a reply keeps the rule from running', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    await outbound(lead.contactId, new Date(since.getTime() + 1000), 'app', 'out');
    expect(
      await processTimer(
        { ...payload(lead.leadId), ruleId },
        { appUrl: 'https://app.test', send: sendOf() },
      ),
    ).toBe('replied');
    expect(await countOf(ruleId)).toBe(0);
  });
});

describe('unreviewed rules', () => {
  // Friday 4 Dec 2026 19:00 Dubai is closed. One open hour resumes Monday 10:00.
  const closed = localToUtc('2026-12-04T19:00', ZONE);
  const mondayTen = localToUtc('2026-12-07T10:00', ZONE);

  beforeEach(async () => {
    await withSystem(projectId, (tx) =>
      tx.delete(automationRules).where(eq(automationRules.projectId, projectId)),
    );
  });

  async function addRule(hours = 1, enabled = true) {
    const id = randomUUID();
    await withSystem(projectId, (tx) =>
      tx.insert(automationRules).values({
        id,
        projectId,
        trigger: 'unreviewed',
        conditions: { hours },
        actions: [{ kind: 'notify' }],
        enabled,
      }),
    );
    return id;
  }

  const countOf = async (id: string) => {
    const [row] = await withSystem(projectId, (tx) =>
      tx
        .select({ runCount: automationRules.runCount })
        .from(automationRules)
        .where(eq(automationRules.id, id)),
    );
    return row?.runCount;
  };

  it('arms one open hour across a closed night', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    const send = sendOf();
    await scheduleUnreviewed({ projectId, leadId: lead.leadId, since: closed }, { send });
    expect(send).toHaveBeenCalledTimes(1);
    const call = send.mock.calls[0];
    expect(call?.[1]).toMatchObject({
      kind: 'unreviewed',
      ruleId,
      leadId: lead.leadId,
      since: closed.toISOString(),
    });
    expect(call?.[2]).toMatchObject({
      startAfter: mondayTen,
      singletonKey: `unreviewed:${lead.leadId}:${ruleId}`,
    });
    expect(mondayTen.toISOString()).toBe(
      nextFireAt(closed, 60, DEFAULT_BUSINESS_HOURS, ZONE).toISOString(),
    );
  });

  it('a test lead and a lead that is no longer new queue nothing', async () => {
    const testLead = await makeLead({ isTest: true });
    const marked = await makeLead();
    await withSystem(projectId, (tx) =>
      tx.update(leads).set({ status: 'mql' }).where(eq(leads.id, marked.leadId)),
    );
    await addRule();
    const send = sendOf();
    await scheduleUnreviewed({ projectId, leadId: testLead.leadId, since: closed }, { send });
    await scheduleUnreviewed({ projectId, leadId: marked.leadId, since: closed }, { send });
    expect(send).not.toHaveBeenCalled();
  });

  it('a disabled rule queues nothing', async () => {
    const lead = await makeLead();
    await addRule(1, false);
    const send = sendOf();
    await scheduleUnreviewed({ projectId, leadId: lead.leadId, since: closed }, { send });
    expect(send).not.toHaveBeenCalled();
  });

  it('fires while the lead is still new and does not send the built-in alert', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    const send = sendOf();
    expect(
      await processTimer(
        {
          projectId,
          leadId: lead.leadId,
          since: closed.toISOString(),
          kind: 'unreviewed',
          ruleId,
        },
        { send },
      ),
    ).toBe('sent');
    expect(await countOf(ruleId)).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(await bells(lead.leadId, managerId)).toBe(0);
  });

  it('a mark before the deadline sends nothing', async () => {
    const lead = await makeLead();
    const ruleId = await addRule();
    await withSystem(projectId, (tx) =>
      tx.update(leads).set({ status: 'sql' }).where(eq(leads.id, lead.leadId)),
    );
    expect(
      await processTimer({
        projectId,
        leadId: lead.leadId,
        since: closed.toISOString(),
        kind: 'unreviewed',
        ruleId,
      }),
    ).toBe('skipped');
    expect(await countOf(ruleId)).toBe(0);
  });

  it('cancel drops the unreviewed job and leaves the no-reply job', async () => {
    const cancel = vi.fn(async () => undefined);
    const leadId = randomUUID();
    await cancelUnreviewed(leadId, {
      queue: {
        findJobs: async () => [
          { id: 'keep', data: { kind: 'no_reply' } },
          { id: 'drop', data: { kind: 'unreviewed' } },
        ],
        cancel,
      },
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('automation.timer', ['drop']);
  });
});
