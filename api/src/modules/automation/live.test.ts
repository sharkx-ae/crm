import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import type { RecordMessageInput } from '../../contracts/functions.ts';
import { getPool } from '../../db/index.ts';
import { getBoss, stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { ingestLead } from '../leads/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { DEFAULT_BUSINESS_HOURS, projects } from '../projects/schema.ts';
import { processWhatsappPayload } from '../whatsapp/process.ts';
import { recordMessage } from '../whatsapp/record-message.ts';
import { waNumbers } from '../whatsapp/schema.ts';
import { nextFireAt } from './hours.ts';
import { automationRules } from './schema.ts';

// A stored live message is what arms the built-in alert. History and a duplicate do not.
// An outbound after that drops the waiting job. The worker path (processWhatsappPayload) does the same.

const db = rawClient();
const since = new Date('2026-11-20T10:00:00.000Z');
const fire = nextFireAt(since, 15, DEFAULT_BUSINESS_HOURS, 'Asia/Dubai');

beforeAll(async () => {
  await db.connect();
  await getBoss();
});
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

let seq = 0;
const phone = () => `+97150${String(++seq).padStart(7, '0')}`;

type Client = { projectId: string; numberId: string; phoneNumberId: string };

async function newClient(): Promise<Client> {
  const projectId = randomUUID();
  const phoneNumberId = `pn-${randomUUID()}`;
  const numberId = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Live ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    const [number] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${String(Math.floor(1e7 + Math.random() * 9e7))}`,
        phoneNumberId,
        wabaId: `waba-${randomUUID()}`,
      })
      .returning({ id: waNumbers.id });
    return number?.id ?? '';
  });
  return { projectId, numberId, phoneNumberId };
}

/** A chat is not a lead: the lead a live message follows is one a person (or another source) already opened. */
const openLead = async (c: Client, customerPhone: string): Promise<string> =>
  (
    await ingestLead({
      projectId: c.projectId,
      source: 'whatsapp',
      externalId: randomUUID(),
      phone: customerPhone,
      answers: {},
      receivedAt: since.toISOString(),
    })
  ).leadId;

const msg = (c: Client, over: Partial<RecordMessageInput> = {}): RecordMessageInput => ({
  projectId: c.projectId,
  numberId: c.numberId,
  waMessageId: `wamid.L_${randomUUID()}`,
  direction: 'in',
  customerPhone: phone(),
  ts: since.toISOString(),
  type: 'text',
  text: 'hello',
  origin: 'customer',
  ...over,
});

type Job = { state: string; start_after: Date; since: string };

const jobsFor = async (leadId: string): Promise<Job[]> =>
  (
    await db.query<Job>(
      `select state, start_after, data->>'since' as since
       from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1
       order by created_on`,
      [leadId],
    )
  ).rows;

const jobsIn = async (projectId: string): Promise<number> =>
  Number(
    (
      await db.query<{ n: string }>(
        `select count(*) n from pgboss.job
         where name = 'automation.timer' and data->>'projectId' = $1`,
        [projectId],
      )
    ).rows[0]?.n,
  );

describe('onLiveMessage', () => {
  it('a live inbound arms one job at nextFireAt, and a duplicate does not arm another', async () => {
    const c = await newClient();
    const customer = phone();
    await openLead(c, customer);
    const input = msg(c, { customerPhone: customer });
    const first = await recordMessage(input);
    const leadId = first.leadId ?? '';
    expect(leadId).not.toBe('');
    const queued = await jobsFor(leadId);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.state).toBe('created');
    expect(queued[0]?.since).toBe(since.toISOString());
    expect(new Date(queued[0]?.start_after ?? 0).toISOString()).toBe(fire.toISOString());

    const again = await recordMessage(input);
    expect(again.duplicate).toBe(true);
    expect(await jobsFor(leadId)).toHaveLength(1);
  });

  it('a chat with no lead arms nothing: it is not a lead until a person marks it', async () => {
    const c = await newClient();
    const stored = await recordMessage(msg(c));
    expect(stored.leadId).toBeNull();
    expect(await jobsIn(c.projectId)).toBe(0);
  });

  it('a history import arms nothing', async () => {
    const c = await newClient();
    const stored = await recordMessage(msg(c, { origin: 'history' }));
    expect(stored.leadId).toBeNull();
    expect(await jobsIn(c.projectId)).toBe(0);
  });

  it('an outbound cancels the waiting no-reply job', async () => {
    const c = await newClient();
    const customer = phone();
    await openLead(c, customer);
    const opened = await recordMessage(msg(c, { customerPhone: customer }));
    const leadId = opened.leadId ?? '';
    expect((await jobsFor(leadId)).map((j) => j.state)).toEqual(['created']);

    await recordMessage(
      msg(c, {
        customerPhone: customer,
        direction: 'out',
        origin: 'app',
        ts: new Date(since.getTime() + 60_000).toISOString(),
      }),
    );
    expect((await jobsFor(leadId)).map((j) => j.state)).toEqual(['cancelled']);
  });

  it('a live message runs a new-lead rule and arms a no-reply rule, then an outbound cancels both', async () => {
    const c = await newClient();
    const newLead = randomUUID();
    const noReply = randomUUID();
    await withSystem(c.projectId, async (tx) => {
      await tx.insert(automationRules).values([
        {
          id: newLead,
          projectId: c.projectId,
          trigger: 'new_lead',
          conditions: { sources: ['whatsapp'] },
          actions: [{ kind: 'notify' }],
        },
        {
          id: noReply,
          projectId: c.projectId,
          trigger: 'no_reply',
          conditions: { minutes: 15 },
          actions: [{ kind: 'assign' }],
        },
      ]);
    });
    const customer = phone();
    await openLead(c, customer);
    const stored = await recordMessage(msg(c, { customerPhone: customer }));
    const leadId = stored.leadId ?? '';
    const queued = await db.query<{ state: string; rule_id: string | null }>(
      `select state, data->>'ruleId' as rule_id
       from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1
       order by created_on`,
      [leadId],
    );
    expect(queued.rows).toHaveLength(2);
    expect(queued.rows.filter((row) => row.rule_id === null)).toHaveLength(1);
    expect(queued.rows.filter((row) => row.rule_id === noReply)).toHaveLength(1);
    const [count] = await withSystem(c.projectId, (tx) =>
      tx
        .select({ runCount: automationRules.runCount })
        .from(automationRules)
        .where(eq(automationRules.id, newLead)),
    );
    expect(count?.runCount).toBe(1);

    await recordMessage(
      msg(c, {
        customerPhone: customer,
        direction: 'out',
        origin: 'app',
        ts: new Date(since.getTime() + 60_000).toISOString(),
      }),
    );
    const after = await db.query<{ state: string }>(
      `select state from pgboss.job
       where name = 'automation.timer' and data->>'leadId' = $1
       order by created_on`,
      [leadId],
    );
    expect(after.rows.map((row) => row.state).sort()).toEqual(['cancelled', 'cancelled']);
  });

  it('the worker path arms a job for a live customer message of a contact with an open lead', async () => {
    const c = await newClient();
    const from = `97150${String(++seq).padStart(7, '0')}`;
    await openLead(c, `+${from}`);
    const result = await processWhatsappPayload(
      {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba-live',
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: {
                    phone_number_id: c.phoneNumberId,
                    display_phone_number: '971412345678',
                  },
                  messages: [
                    {
                      from,
                      id: `wamid.W_${randomUUID()}`,
                      timestamp: String(Math.floor(since.getTime() / 1000)),
                      type: 'text',
                      text: { body: 'hello' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      { receivedAt: since, heartbeat: async () => {} },
    );
    expect(result.projectIds).toEqual([c.projectId]);
    expect(await jobsIn(c.projectId)).toBe(1);
  });
});
