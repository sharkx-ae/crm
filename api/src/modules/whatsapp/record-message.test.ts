import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import type { RecordMessageInput } from '../../contracts/functions.ts';
import { getPool } from '../../db/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { ingestLead } from '../leads/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { recordMessage, recordMessageTx } from './record-message.ts';
import { waNumbers, waPendingNames } from './schema.ts';

const db = rawClient();
beforeAll(() => db.connect());
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type Client = { projectId: string; numberId: string; number2Id: string };
let seq = 0;
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

/** A fresh client: stages, two WhatsApp numbers, nothing else, so each test starts from nothing. */
async function newClient(): Promise<Client> {
  const projectId = randomUUID();
  return withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Rec ${projectId}`, city: 'Dubai' });
    await tx
      .insert(pipelineStages)
      .values(['New', 'Contacted'].map((name, i) => ({ projectId, name, position: i + 1 })));
    const numbers = await tx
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
    return { projectId, numberId: numbers[0]?.id ?? '', number2Id: numbers[1]?.id ?? '' };
  });
}

/** A valid UAE mobile that is unique per call. */
const phone = () => `+97150${String(++seq).padStart(7, '0')}`;
const wamid = () => `wamid.T_${randomUUID()}`;

const msg = (c: Client, over: Partial<RecordMessageInput> = {}): RecordMessageInput => ({
  projectId: c.projectId,
  numberId: c.numberId,
  waMessageId: wamid(),
  direction: 'in',
  customerPhone: phone(),
  ts: '2026-11-20T10:00:00.000Z',
  type: 'text',
  text: 'hello',
  origin: 'customer',
  ...over,
});

/** Records in its own transaction, then runs the after-commit step like the processor does. */
async function rec(c: Client, input: RecordMessageInput, name?: string) {
  const out = await withSystem(c.projectId, (tx) =>
    recordMessageTx(tx, input, { contactName: name ?? null }),
  );
  await out.afterCommit();
  return out;
}

const n = async (sql: string, params: unknown[]): Promise<number> =>
  Number((await db.query<{ n: string }>(sql, params)).rows[0]?.n);
const rowOf = async <T extends object>(sql: string, params: unknown[]): Promise<T | undefined> =>
  (await db.query(sql, params)).rows[0] as T | undefined;

const leadsOf = (p: string) => n('select count(*) as n from leads where project_id = $1', [p]);
const contactsOf = (p: string) =>
  n('select count(*) as n from contacts where project_id = $1', [p]);
const messagesOf = (p: string) =>
  n('select count(*) as n from wa_messages where project_id = $1', [p]);
const convosOf = (p: string) =>
  n('select count(*) as n from wa_conversations where project_id = $1', [p]);
const feedOf = (p: string, kind: string) =>
  n('select count(*) as n from change_feed where project_id = $1 and kind = $2', [p, kind]);
const bells = (p: string) =>
  n(`select count(*) as n from notifications where project_id = $1 and kind = 'new_lead'`, [p]);
const auditOf = (p: string, like: string) =>
  n('select count(*) as n from audit_log where project_id = $1 and action like $2', [p, like]);

async function leadFor(c: Client, e164: string, status?: string, isTest = false): Promise<string> {
  const r = await ingestLead({
    projectId: c.projectId,
    source: 'website',
    externalId: randomUUID(),
    phone: e164,
    answers: {},
    receivedAt: new Date().toISOString(),
    isTest,
  });
  if (status) await db.query('update leads set status = $1 where id = $2', [status, r.leadId]);
  return r.leadId;
}

describe('recordMessage: a live customer message from an unknown number', () => {
  it('creates the contact, a whatsapp lead, the conversation, the message and the bell, in one go', async () => {
    const c = await newClient();
    await seedUser({ role: 'client', projectId: c.projectId });
    const input = msg(c);
    const out = await rec(c, input, 'New Prospect');

    expect(out.result).toMatchObject({ duplicate: false });
    expect(out.result.leadId).toBeTruthy();
    expect(out.inserted).toBe(true);
    expect(await contactsOf(c.projectId)).toBe(1);
    const contact = await rowOf<{ name: string; phone_e164: string }>(
      'select name, phone_e164 from contacts where project_id = $1',
      [c.projectId],
    );
    expect(contact).toEqual({ name: 'New Prospect', phone_e164: input.customerPhone });
    const lead = await rowOf<{ source: string; external_id: string; status: string }>(
      'select source, external_id, status from leads where id = $1',
      [out.result.leadId],
    );
    expect(lead).toEqual({ source: 'whatsapp', external_id: input.waMessageId, status: 'new' });
    expect(await convosOf(c.projectId)).toBe(1);
    expect(await messagesOf(c.projectId)).toBe(1);
    expect(await auditOf(c.projectId, 'lead.created')).toBe(1);
    expect(await bells(c.projectId)).toBeGreaterThan(0);
    expect(await feedOf(c.projectId, 'message')).toBe(1);
    expect(await feedOf(c.projectId, 'lead')).toBe(1);
  });

  it('rolls everything back with the transaction: message, lead, contact and conversation are all absent', async () => {
    const c = await newClient();
    await expect(
      withSystem(c.projectId, async (tx) => {
        const out = await recordMessageTx(tx, msg(c));
        expect(out.result.leadId).toBeTruthy(); // the lead existed inside the transaction
        throw new Error('boom after the lead insert');
      }),
    ).rejects.toThrow('boom');
    expect(await leadsOf(c.projectId)).toBe(0);
    expect(await contactsOf(c.projectId)).toBe(0);
    expect(await convosOf(c.projectId)).toBe(0);
    expect(await messagesOf(c.projectId)).toBe(0);
    expect(await bells(c.projectId)).toBe(0);
  });

  it('the public recordMessage() opens its own transaction and notifies', async () => {
    const c = await newClient();
    await seedUser({ role: 'client', projectId: c.projectId });
    const r = await recordMessage(msg(c), { contactName: 'Via Public' });
    expect(r.duplicate).toBe(false);
    expect(await bells(c.projectId)).toBeGreaterThan(0);
  });
});

describe('recordMessage: a known contact', () => {
  it.each(['new', 'mql', 'sql'])(
    'attaches to the open %s lead: no new lead, no merged event',
    async (status) => {
      const c = await newClient();
      const e164 = phone();
      const open = await leadFor(c, e164, status);
      // leadFor already notified every manager. Attaching must not add another bell.
      const before = await bells(c.projectId);
      const out = await rec(c, msg(c, { customerPhone: e164 }));
      expect(out.result.leadId).toBe(open);
      expect(await leadsOf(c.projectId)).toBe(1);
      expect(await auditOf(c.projectId, 'lead.merged')).toBe(0);
      expect(
        await n(`select count(*) as n from lead_events where lead_id = $1 and kind = 'merged'`, [
          open,
        ]),
      ).toBe(0);
      expect(await bells(c.projectId)).toBe(before);
    },
  );

  it('a contact whose only lead is Not qualified gets a new lead', async () => {
    const c = await newClient();
    const e164 = phone();
    const closed = await leadFor(c, e164, 'not_qualified');
    const out = await rec(c, msg(c, { customerPhone: e164 }));
    expect(out.result.leadId).not.toBe(closed);
    expect(await leadsOf(c.projectId)).toBe(2);
    expect(await contactsOf(c.projectId)).toBe(1);
  });

  it('a test lead is not a match: a real lead is created', async () => {
    const c = await newClient();
    const e164 = phone();
    const test = await leadFor(c, e164, undefined, true);
    const out = await rec(c, msg(c, { customerPhone: e164 }));
    expect(out.result.leadId).not.toBe(test);
    expect(await leadsOf(c.projectId)).toBe(2);
  });

  it('two numbers of one client messaging the same customer: one contact, two conversations, one lead', async () => {
    const c = await newClient();
    const e164 = phone();
    const a = await rec(c, msg(c, { customerPhone: e164 }));
    const b = await rec(c, msg(c, { customerPhone: e164, numberId: c.number2Id }));
    expect(await contactsOf(c.projectId)).toBe(1);
    expect(await convosOf(c.projectId)).toBe(2);
    expect(await leadsOf(c.projectId)).toBe(1);
    expect(b.result.leadId).toBe(a.result.leadId);
  });
});

describe('recordMessage: history and business-first chats create no lead (Q1, Q2)', () => {
  it('a name remembered before the contact existed is applied when the chat is stored', async () => {
    const c = await newClient();
    const e164 = phone();
    await withSystem(c.projectId, (tx) =>
      tx
        .insert(waPendingNames)
        .values({ projectId: c.projectId, phoneE164: e164, name: 'Layla Hassan' }),
    );
    await rec(c, msg(c, { customerPhone: e164, origin: 'history' }));
    expect(
      await rowOf<{ name: string }>('select name from contacts where project_id = $1', [
        c.projectId,
      ]),
    ).toEqual({ name: 'Layla Hassan' });
    expect(await leadsOf(c.projectId)).toBe(0);
  });

  it('a history message from an unknown number: contact, conversation, message; no lead, no bell, no audit, no owner', async () => {
    const c = await newClient();
    await seedUser({ role: 'client', projectId: c.projectId });
    const out = await rec(c, msg(c, { origin: 'history' }));
    expect(out.result.leadId).toBeNull();
    expect(await contactsOf(c.projectId)).toBe(1);
    expect(await convosOf(c.projectId)).toBe(1);
    expect(await messagesOf(c.projectId)).toBe(1);
    expect(await leadsOf(c.projectId)).toBe(0);
    expect(await bells(c.projectId)).toBe(0);
    expect(await auditOf(c.projectId, 'lead.%')).toBe(0);
  });

  it('a history message of a contact that has an open lead does not touch it and reports no lead', async () => {
    const c = await newClient();
    const e164 = phone();
    await leadFor(c, e164);
    const out = await rec(c, msg(c, { customerPhone: e164, origin: 'history' }));
    expect(out.result.leadId).toBeNull();
    expect(await leadsOf(c.projectId)).toBe(1);
  });

  it('history writes one feed row per new chat, not per message', async () => {
    const c = await newClient();
    const e164 = phone();
    for (let i = 0; i < 3; i++) await rec(c, msg(c, { customerPhone: e164, origin: 'history' }));
    expect(await messagesOf(c.projectId)).toBe(3);
    expect(await feedOf(c.projectId, 'message')).toBe(1);
  });

  it('an echo to an unknown number creates contact and conversation but no lead', async () => {
    const c = await newClient();
    const out = await rec(c, msg(c, { origin: 'app', direction: 'out', text: 'Hello from us' }));
    expect(out.result.leadId).toBeNull();
    expect(await contactsOf(c.projectId)).toBe(1);
    expect(await convosOf(c.projectId)).toBe(1);
    expect(await leadsOf(c.projectId)).toBe(0);
    expect(await bells(c.projectId)).toBe(0);
  });

  it('an echo to a contact with an open lead reports that lead and creates none', async () => {
    const c = await newClient();
    const e164 = phone();
    const open = await leadFor(c, e164);
    const out = await rec(c, msg(c, { customerPhone: e164, origin: 'app', direction: 'out' }));
    expect(out.result.leadId).toBe(open);
    expect(await leadsOf(c.projectId)).toBe(1);
  });
});

describe('recordMessage: the same message again', () => {
  it('a live redelivery is a duplicate: no second row, lead, bell or feed row', async () => {
    const c = await newClient();
    const input = msg(c);
    const first = await rec(c, input);
    const feed = await feedOf(c.projectId, 'message');
    const again = await rec(c, input);
    expect(again.result).toEqual({
      messageId: first.result.messageId,
      duplicate: true,
      leadId: first.result.leadId,
    });
    expect(again.inserted).toBe(false);
    expect(await messagesOf(c.projectId)).toBe(1);
    expect(await leadsOf(c.projectId)).toBe(1);
    expect(await feedOf(c.projectId, 'message')).toBe(feed);
  });

  it('live evidence beats history: a history row becomes app, in either order', async () => {
    const c = await newClient();
    const e164 = phone();
    const id1 = wamid();
    await rec(
      c,
      msg(c, { customerPhone: e164, waMessageId: id1, origin: 'history', direction: 'out' }),
    );
    await rec(
      c,
      msg(c, { customerPhone: e164, waMessageId: id1, origin: 'app', direction: 'out' }),
    );
    expect(
      (
        await rowOf<{ origin: string }>('select origin from wa_messages where wa_message_id = $1', [
          id1,
        ])
      )?.origin,
    ).toBe('app');

    const id2 = wamid();
    await rec(
      c,
      msg(c, { customerPhone: e164, waMessageId: id2, origin: 'app', direction: 'out' }),
    );
    await rec(
      c,
      msg(c, { customerPhone: e164, waMessageId: id2, origin: 'history', direction: 'out' }),
    );
    expect(
      (
        await rowOf<{ origin: string }>('select origin from wa_messages where wa_message_id = $1', [
          id2,
        ])
      )?.origin,
    ).toBe('app');
    expect(await messagesOf(c.projectId)).toBe(2);
  });

  it('a live customer message that history already holds becomes customer, with the lead the live message earns', async () => {
    const c = await newClient();
    const e164 = phone();
    const id = wamid();
    await rec(c, msg(c, { customerPhone: e164, waMessageId: id, origin: 'history' }));
    expect(await leadsOf(c.projectId)).toBe(0);
    const live = await rec(c, msg(c, { customerPhone: e164, waMessageId: id, origin: 'customer' }));
    // A duplicate never creates a lead; the next new live message does.
    expect(live.result.duplicate).toBe(true);
    expect(live.result.leadId).toBeNull();
    expect(
      (
        await rowOf<{ origin: string }>('select origin from wa_messages where wa_message_id = $1', [
          id,
        ])
      )?.origin,
    ).toBe('customer');
    const next = await rec(c, msg(c, { customerPhone: e164 }));
    expect(next.result.leadId).toBeTruthy();
  });

  it('upgrades other to a real type and fills empty text, never overwrites direction, time or text', async () => {
    const c = await newClient();
    const e164 = phone();
    const id = wamid();
    await rec(
      c,
      msg(c, {
        customerPhone: e164,
        waMessageId: id,
        origin: 'history',
        type: 'other',
        text: undefined,
        ts: '2026-11-01T08:00:00.000Z',
      }),
    );
    await rec(
      c,
      msg(c, {
        customerPhone: e164,
        waMessageId: id,
        origin: 'history',
        type: 'image',
        text: 'Caption',
        direction: 'out',
        ts: '2026-11-02T08:00:00.000Z',
      }),
    );
    const row = await rowOf<{ type: string; text: string; direction: string; ts: Date }>(
      'select type, text, direction, ts from wa_messages where wa_message_id = $1',
      [id],
    );
    expect(row).toMatchObject({ type: 'image', text: 'Caption', direction: 'in' });
    expect(row?.ts.toISOString()).toBe('2026-11-01T08:00:00.000Z');
    await rec(
      c,
      msg(c, {
        customerPhone: e164,
        waMessageId: id,
        origin: 'history',
        type: 'video',
        text: 'Other caption',
      }),
    );
    const after = await rowOf<{ type: string; text: string }>(
      'select type, text from wa_messages where wa_message_id = $1',
      [id],
    );
    expect(after).toEqual({ type: 'image', text: 'Caption' });
  });
});

describe('recordMessage: conversation markers', () => {
  it('uses the message time, so out-of-order delivery never moves a last time backwards', async () => {
    const c = await newClient();
    const e164 = phone();
    await rec(
      c,
      msg(c, { customerPhone: e164, ts: '2026-11-10T10:00:00.000Z', origin: 'history' }),
    );
    await rec(
      c,
      msg(c, {
        customerPhone: e164,
        ts: '2026-11-12T10:00:00.000Z',
        origin: 'history',
        direction: 'out',
      }),
    );
    await rec(
      c,
      msg(c, { customerPhone: e164, ts: '2026-11-05T10:00:00.000Z', origin: 'history' }),
    );
    const conv = await rowOf<{ m: Date; i: Date; o: Date }>(
      'select last_message_at as m, last_inbound_at as i, last_outbound_at as o from wa_conversations where project_id = $1',
      [c.projectId],
    );
    expect(conv?.m.toISOString()).toBe('2026-11-12T10:00:00.000Z');
    expect(conv?.i.toISOString()).toBe('2026-11-10T10:00:00.000Z');
    expect(conv?.o.toISOString()).toBe('2026-11-12T10:00:00.000Z');
  });

  it('a chat with only inbound messages has no outbound time', async () => {
    const c = await newClient();
    await rec(c, msg(c));
    const conv = await rowOf<{ o: Date | null }>(
      'select last_outbound_at as o from wa_conversations where project_id = $1',
      [c.projectId],
    );
    expect(conv?.o).toBeNull();
  });
});

describe('recordMessage: refusals', () => {
  it("another client's number is not found", async () => {
    const a = await newClient();
    const b = await newClient();
    await expect(
      withSystem(a.projectId, (tx) => recordMessageTx(tx, msg(a, { numberId: b.numberId }))),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await messagesOf(a.projectId)).toBe(0);
  });

  it('an unknown project is not found', async () => {
    const c = await newClient();
    const ghost = randomUUID();
    await expect(
      withSystem(ghost, (tx) => recordMessageTx(tx, msg(c, { projectId: ghost }))),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('a phone libphonenumber rejects is a validation error and writes nothing', async () => {
    const c = await newClient();
    await expect(
      withSystem(c.projectId, (tx) =>
        recordMessageTx(tx, msg(c, { customerPhone: '+15550100002' })),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await contactsOf(c.projectId)).toBe(0);
    expect(await messagesOf(c.projectId)).toBe(0);
  });

  it('a WhatsApp id that belongs to another client is skipped as a collision, with no message of ours', async () => {
    const a = await newClient();
    const b = await newClient();
    const id = wamid();
    await rec(a, msg(a, { waMessageId: id }));
    const before = await n(
      `select count(*) as n from error_log where fingerprint = 'wa.message:collision'`,
      [],
    );
    const out = await rec(b, msg(b, { waMessageId: id }));
    expect(out.collision).toBe(true);
    expect(out.result.duplicate).toBe(true);
    expect(out.inserted).toBe(false);
    expect(await messagesOf(b.projectId)).toBe(0);
    expect(await leadsOf(b.projectId)).toBe(0);
    expect(
      await n(`select count(*) as n from error_log where fingerprint = 'wa.message:collision'`, []),
    ).toBeGreaterThan(before);
  });
});

describe('photos (R7)', () => {
  const photo = (c: Client, over: Partial<RecordMessageInput> = {}) =>
    msg(c, {
      type: 'image',
      text: 'Before',
      media: { id: `media-${randomUUID()}`, mime: 'image/jpeg' },
      ...over,
    });
  const rows = (messageId: string) =>
    rowOf<{ status: string; media_id: string; mime: string | null; attempts: number }>(
      'select status, media_id, mime, attempts from wa_media where message_id = $1',
      [messageId],
    );
  const total = (projectId: string) =>
    n('select count(*) as n from wa_media where project_id = $1', [projectId]);

  it('a live photo stores a pending row with the media id and mime, in the message transaction', async () => {
    const c = await newClient();
    const input = photo(c);
    const out = await rec(c, input);
    expect(out.inserted).toBe(true);
    expect(out.mediaMessageId).toBe(out.result.messageId);
    expect(await rows(out.result.messageId)).toMatchObject({
      status: 'pending',
      media_id: input.media?.id,
      mime: 'image/jpeg',
      attempts: 0,
    });
  });

  it('the same photo again is a duplicate: one row, and no second download is asked for', async () => {
    const c = await newClient();
    const input = photo(c);
    const first = await rec(c, input);
    const again = await rec(c, input);
    expect(again.result.duplicate).toBe(true);
    expect(again.mediaMessageId).toBeNull();
    expect(await total(c.projectId)).toBe(1);
    expect(first.mediaMessageId).not.toBeNull();
  });

  it('a history placeholder then its media follow-up gives one row, filled by the follow-up', async () => {
    const c = await newClient();
    const id = wamid();
    const customerPhone = phone();
    const placeholder = await rec(
      c,
      msg(c, { waMessageId: id, customerPhone, type: 'other', text: undefined, origin: 'history' }),
    );
    expect(placeholder.mediaMessageId).toBeNull();
    expect(await total(c.projectId)).toBe(0);

    const followUp = await rec(c, photo(c, { waMessageId: id, customerPhone, origin: 'history' }));
    expect(followUp.result.duplicate).toBe(true);
    expect(followUp.mediaMessageId).toBe(placeholder.result.messageId);
    expect(await total(c.projectId)).toBe(1);
    expect(
      await rowOf('select type, text from wa_messages where id = $1', [
        placeholder.result.messageId,
      ]),
    ).toMatchObject({ type: 'image', text: 'Before' });
  });

  it('out of order (follow-up first, placeholder later) still gives one row and keeps the photo', async () => {
    const c = await newClient();
    const id = wamid();
    const customerPhone = phone();
    const first = await rec(c, photo(c, { waMessageId: id, customerPhone, origin: 'history' }));
    await rec(
      c,
      msg(c, { waMessageId: id, customerPhone, type: 'other', text: undefined, origin: 'history' }),
    );
    expect(await total(c.projectId)).toBe(1);
    expect(
      await rowOf('select type from wa_messages where id = $1', [first.result.messageId]),
    ).toMatchObject({ type: 'image' });
  });

  it('a photo with no media id, or a type that has no file (sticker, location), stores no row', async () => {
    const c = await newClient();
    await rec(c, msg(c, { type: 'image', text: 'no id' }));
    await rec(c, msg(c, { type: 'audio', text: undefined }));
    await rec(c, msg(c, { type: 'sticker', text: undefined, media: { id: 'st-1' } }));
    await rec(c, msg(c, { type: 'location', text: undefined, media: { id: 'loc-1' } }));
    expect(await total(c.projectId)).toBe(0);
  });

  it('R15: a live video, voice note and document each store a pending row; the document keeps its cleaned name', async () => {
    const c = await newClient();
    for (const [type, mime, fileName] of [
      ['video', 'video/mp4', undefined],
      ['audio', 'audio/ogg; codecs=opus', undefined],
      ['document', 'application/pdf', 'Brochure.pdf'],
    ] as const) {
      const out = await rec(
        c,
        msg(c, {
          type,
          text: type === 'audio' ? undefined : 'cap',
          media: { id: `media-${randomUUID()}`, mime, ...(fileName ? { fileName } : {}) },
        }),
      );
      expect(out.mediaMessageId, type).toBe(out.result.messageId);
      expect(
        await rowOf<{ status: string; mime: string | null; file_name: string | null }>(
          'select status, mime, file_name from wa_media where message_id = $1',
          [out.result.messageId],
        ),
      ).toMatchObject({ status: 'pending', mime, file_name: fileName ?? null });
    }
    expect(await total(c.projectId)).toBe(3);
  });

  it('R15: a document placeholder then its follow-up gives one row with the name; a repeat is a duplicate', async () => {
    const c = await newClient();
    const id = wamid();
    const customerPhone = phone();
    await rec(
      c,
      msg(c, { waMessageId: id, customerPhone, type: 'other', text: undefined, origin: 'history' }),
    );
    const input = msg(c, {
      waMessageId: id,
      customerPhone,
      type: 'document',
      text: undefined,
      origin: 'history',
      media: { id: `media-${randomUUID()}`, mime: 'application/pdf', fileName: 'Terms.pdf' },
    });
    const followUp = await rec(c, input);
    expect(followUp.mediaMessageId).not.toBeNull();
    expect((await rec(c, input)).mediaMessageId).toBeNull();
    expect(await total(c.projectId)).toBe(1);
    expect(
      await rowOf('select file_name from wa_media where message_id = $1', [
        followUp.result.messageId,
      ]),
    ).toMatchObject({ file_name: 'Terms.pdf' });
  });

  it('the message and its photo row go together when the chat is deleted (cascade)', async () => {
    const c = await newClient();
    const out = await rec(c, photo(c));
    await db.query('delete from wa_conversations where project_id = $1', [c.projectId]);
    expect(await rows(out.result.messageId)).toBeUndefined();
  });
});
