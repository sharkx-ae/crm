import { describe, expect, it } from 'vitest';
import { WA_FIXTURE, waFixtureJson } from '../../../tests/helpers/whatsapp.ts';
import {
  customerPhone,
  mapType,
  parseAccountUpdate,
  parseEchoesChange,
  parseEnvelope,
  parseHistoryChange,
  parseMessagesChange,
  parseStateSync,
  phoneNumberIdOf,
  tsToIso,
  type WaChange,
} from './payload.ts';

const RECEIVED = new Date('2026-11-28T12:00:00.000Z');
const NOW = new Date('2026-11-28T12:00:00.000Z');
const ctx = { receivedAt: RECEIVED, now: NOW };

function changesOf(name: string): WaChange[] {
  const env = parseEnvelope(waFixtureJson(name));
  if (!env.ok) throw new Error(`${name} is not an envelope`);
  return env.changes;
}
const firstValue = (name: string): Record<string, unknown> => {
  const c = changesOf(name)[0];
  if (!c) throw new Error(`${name} has no change`);
  return c.value;
};

describe('tsToIso', () => {
  it('reads epoch seconds as a string or a number', () => {
    expect(tsToIso('1780000001', RECEIVED, NOW)).toBe('2026-05-28T20:26:41.000Z');
    expect(tsToIso(1780000001, RECEIVED, NOW)).toBe('2026-05-28T20:26:41.000Z');
  });

  it('falls back for anything that is not a believable timestamp', () => {
    const fb = RECEIVED.toISOString();
    for (const bad of [undefined, null, '', 'abc', '12.5', '-5', {}, NaN, '0', '1230767999']) {
      expect(tsToIso(bad, RECEIVED, NOW), String(bad)).toBe(fb);
    }
    // more than two days ahead of now
    expect(tsToIso(String(NOW.getTime() / 1000 + 3 * 24 * 3600), RECEIVED, NOW)).toBe(fb);
    // one day ahead is tolerated (clock skew)
    const ahead = NOW.getTime() / 1000 + 24 * 3600;
    expect(tsToIso(String(ahead), RECEIVED, NOW)).toBe(new Date(ahead * 1000).toISOString());
  });
});

describe('customerPhone', () => {
  it('turns Meta digits into E.164 for valid numbers of any country', () => {
    expect(customerPhone('971500000001')).toBe('+971500000001');
    expect(customerPhone('+971500000001')).toBe('+971500000001');
    expect(customerPhone('212612345678')).toBe('+212612345678');
    expect(customerPhone('14155552671')).toBe('+14155552671');
  });

  it('is null for anything that is not a plain valid number', () => {
    for (const bad of [
      undefined,
      null,
      42,
      '',
      'abc',
      '12345',
      '9715000000', // too short for a UAE mobile
      '15550100002', // the F3a placeholder: not valid
      '120363025246125486@g.us', // a group id
      'BSUID.FIXTURE.0001',
      '9715000000011111111',
    ]) {
      expect(customerPhone(bad), String(bad)).toBeNull();
    }
  });
});

describe('mapType', () => {
  const item = (o: Record<string, unknown>) => o;
  it('maps text, media (with caption), location, button and interactive', () => {
    expect(mapType('text', item({ text: { body: ' hello ' } }))).toEqual({
      type: 'text',
      text: ' hello ',
    });
    expect(mapType('image', item({ image: { caption: 'cap' } }))).toEqual({
      type: 'image',
      text: 'cap',
    });
    expect(mapType('image', item({ image: {} }))).toEqual({ type: 'image', text: null });
    for (const t of ['audio', 'video', 'document', 'sticker']) {
      expect(mapType(t, item({ [t]: { id: '1' } })).type).toBe(t);
    }
    expect(mapType('location', item({ location: { name: 'Home' } }))).toEqual({
      type: 'location',
      text: null,
    });
    expect(mapType('button', item({ button: { text: 'Yes' } }))).toEqual({
      type: 'text',
      text: 'Yes',
    });
    expect(
      mapType('interactive', item({ interactive: { button_reply: { title: 'Book' } } })),
    ).toEqual({ type: 'text', text: 'Book' });
    expect(
      mapType('interactive', item({ interactive: { list_reply: { title: 'Menu' } } })).text,
    ).toBe('Menu');
  });

  it('keeps the media id, mime and document name of a photo, video, voice note or document (R7, R15); stickers stay a label', () => {
    expect(
      mapType('image', item({ image: { id: ' 9001 ', mime_type: 'image/jpeg', caption: 'cap' } })),
    ).toEqual({ type: 'image', text: 'cap', media: { id: '9001', mime: 'image/jpeg' } });
    expect(mapType('image', item({ image: { id: 9002 } })).media).toEqual({ id: '9002' });
    expect(mapType('image', item({ image: { id: 'x'.repeat(300) } })).media).toBeUndefined();
    expect(
      mapType(
        'document',
        item({
          document: {
            id: '77',
            mime_type: 'application/pdf',
            filename: '..\\x/Brochure\u0000 2026.pdf',
            caption: 'see',
          },
        }),
      ),
    ).toEqual({
      type: 'document',
      text: 'see',
      media: { id: '77', mime: 'application/pdf', fileName: 'Brochure 2026.pdf' },
    });
    expect(
      mapType('video', item({ video: { id: '5', mime_type: 'video/mp4', caption: 'c' } })),
    ).toEqual({
      type: 'video',
      text: 'c',
      media: { id: '5', mime: 'video/mp4' },
    });
    // A voice note carries no caption, whatever the payload says.
    expect(
      mapType(
        'audio',
        item({ audio: { id: '6', mime_type: 'audio/ogg; codecs=opus', caption: 'x' } }),
      ),
    ).toEqual({ type: 'audio', text: null, media: { id: '6', mime: 'audio/ogg; codecs=opus' } });
    expect(
      mapType('sticker', item({ sticker: { id: '1', mime_type: 'image/webp' } })).media,
    ).toBeUndefined();
  });

  it('maps placeholders, orders, contacts, system, unsupported and unknown kinds to other', () => {
    for (const t of ['media_placeholder', 'order', 'contacts', 'system', 'unsupported', 'x', '']) {
      expect(mapType(t, item({})), t).toEqual({
        type: 'other',
        text: null,
        kind: t === '' ? 'unknown' : t,
      });
    }
    expect(mapType(undefined, {})).toEqual({ type: 'other', text: null, kind: 'unknown' });
    // Meta's readable text is kept for a system notice and a catalog order; the sub-kind of `unsupported` is named.
    expect(mapType('system', item({ system: { body: 'User changed number' } }))).toEqual({
      type: 'text',
      text: 'User changed number',
    });
    expect(mapType('order', item({ order: { text: 'Two boxes' } }))).toEqual({
      type: 'text',
      text: 'Two boxes',
    });
    expect(mapType('unsupported', item({ unsupported: { type: 'poll_creation' } })).kind).toBe(
      'unsupported_poll_creation',
    );
    expect(mapType('unsupported', item({})).kind).toBe('unsupported');
    // Events that Meta may wrap as `unsupported` are ignored like the real ones.
    for (const sub of ['reaction', 'edit', 'poll_update', 'pin', 'keep_in_chat']) {
      expect(mapType('unsupported', item({ unsupported: { type: sub } })).ignore, sub).toBe(sub);
    }
    // The kind is a name for the logs: letters and underscores only.
    expect(mapType('Pay-ment 9!', item({})).kind).toBe('payment');
  });

  it('flags reaction, edit and revoke as ignored', () => {
    expect(mapType('reaction', {}).ignore).toBe('reaction');
    expect(mapType('edit', {}).ignore).toBe('edit');
    expect(mapType('revoke', {}).ignore).toBe('revoke');
  });

  it('caps text at 8000 characters, strips NUL and drops blank text', () => {
    expect(mapType('text', { text: { body: 'a'.repeat(9000) } }).text).toHaveLength(8000);
    expect(mapType('text', { text: { body: 'a\u0000b' } }).text).toBe('ab');
    expect(mapType('text', { text: { body: '   ' } }).text).toBeNull();
    expect(mapType('text', { text: { body: 5 } }).text).toBe('5');
    expect(mapType('text', { text: 'not an object' }).text).toBeNull();
  });
});

describe('parseEnvelope', () => {
  it('lists every change with the entry id as its account', () => {
    const env = parseEnvelope(waFixtureJson('batched-two-changes'));
    expect(env.ok && env.changes.map((c) => [c.wabaId, c.field])).toEqual([
      [WA_FIXTURE.waba1, 'messages'],
      [WA_FIXTURE.waba1, 'messages'],
    ]);
  });

  it('keeps the object name and unknown fields (object page, unknown field)', () => {
    const page = parseEnvelope(waFixtureJson('object-page'));
    expect(page.ok && page.object).toBe('page');
    const unknown = parseEnvelope(waFixtureJson('unknown-field'));
    expect(unknown.ok && unknown.changes[0]?.field).toBe('message_template_status_update');
  });

  it('refuses a body that is not an envelope, and skips a broken entry or change', () => {
    expect(parseEnvelope(waFixtureJson('bad-envelope'))).toEqual({ ok: false });
    for (const bad of [null, 'x', 5, [], {}, { object: 5, entry: [] }, { object: 'a' }]) {
      expect(parseEnvelope(bad), JSON.stringify(bad)).toEqual({ ok: false });
    }
    const env = parseEnvelope({
      object: 'whatsapp_business_account',
      entry: [
        'junk',
        { changes: [] },
        { id: 7, changes: [{ field: 'messages', value: { a: 1 } }, { field: 5 }, null] },
      ],
    });
    expect(env).toEqual({
      ok: true,
      object: 'whatsapp_business_account',
      changes: [{ wabaId: '7', field: 'messages', value: { a: 1 } }],
      skippedEntries: 4,
    });
  });

  it('reads the routing key', () => {
    expect(phoneNumberIdOf(firstValue('messages-unknown'))).toBe(WA_FIXTURE.phoneNumberId1);
    expect(phoneNumberIdOf({})).toBeNull();
    expect(phoneNumberIdOf({ metadata: 'x' })).toBeNull();
  });
});

describe('parseMessagesChange', () => {
  it('normalises a live text message with the customer profile name', () => {
    const out = parseMessagesChange(firstValue('messages-known-open'), ctx);
    expect(out.skipped).toEqual({});
    expect(out.messages).toEqual([
      {
        waMessageId: 'wamid.F3B_live_known_1',
        direction: 'in',
        customerPhone: WA_FIXTURE.customer(1),
        ts: '2026-05-28T20:26:41.000Z',
        type: 'text',
        text: 'Is the offer still on?',
        contactName: 'Layla Hassan',
      },
    ]);
  });

  it('stores a media caption as text and an unknown kind as other', () => {
    const media = parseMessagesChange(firstValue('messages-media'), ctx).messages[0];
    expect(media).toMatchObject({ type: 'image', text: 'My passport photo' });
    const odd = parseMessagesChange(firstValue('messages-unknown-type'), ctx).messages[0];
    expect(odd).toMatchObject({ type: 'other', text: null });
  });

  it('counts statuses as ignored and stores nothing', () => {
    const out = parseMessagesChange(firstValue('messages-statuses'), ctx);
    expect(out.messages).toEqual([]);
    expect(out.ignored).toEqual({ statuses: 1 });
  });

  it('ignores reaction, edit and revoke (Q6)', () => {
    expect(parseMessagesChange(firstValue('messages-reaction'), ctx)).toMatchObject({
      messages: [],
      ignored: { reaction: 1 },
    });
    expect(parseMessagesChange(firstValue('messages-edit-revoke'), ctx)).toMatchObject({
      messages: [],
      ignored: { edit: 1, revoke: 1 },
    });
  });

  it('skips a message with no phone (new identity model) as no_phone', () => {
    const out = parseMessagesChange(firstValue('messages-no-phone'), ctx);
    expect(out.messages).toEqual([]);
    expect(out.skipped).toEqual({ no_phone: 1 });
  });

  it('skips items that are not messages without throwing, and counts the error array', () => {
    const out = parseMessagesChange(
      {
        messages: [null, 'x', { type: 'text' }, { id: '', from: '971500000001' }],
        errors: [{ code: 131000 }],
      },
      ctx,
    );
    expect(out.messages).toEqual([]);
    expect(out.skipped).toEqual({ bad_item: 4 });
    expect(out.ignored).toEqual({ errors: 1 });
  });

  it('falls back to the arrival time for a bad timestamp and keeps unknown keys harmlessly', () => {
    const out = parseMessagesChange(
      {
        messages: [
          {
            from: '971500000001',
            id: 'wamid.X',
            timestamp: 'nope',
            type: 'text',
            text: { body: 'hi', extra: 1 },
            brand_new_key: { deep: true },
          },
        ],
      },
      ctx,
    );
    expect(out.messages[0]?.ts).toBe(RECEIVED.toISOString());
  });

  it('a value with no messages is empty', () => {
    expect(parseMessagesChange({}, ctx)).toEqual({ messages: [], skipped: {}, ignored: {} });
  });
});

describe('parseEchoesChange', () => {
  it('normalises an echo: outbound, customer = to', () => {
    const out = parseEchoesChange(firstValue('echo-known'), ctx);
    expect(out.messages).toEqual([
      {
        waMessageId: 'wamid.F3B_echo_known_1',
        direction: 'out',
        customerPhone: WA_FIXTURE.customer(1),
        ts: '2026-05-28T20:26:50.000Z',
        type: 'text',
        text: 'Yes, it is. Shall we book a viewing?',
        contactName: null,
      },
    ]);
  });

  it('reads an echo to an unknown number the same way (the processor decides what to create)', () => {
    expect(
      parseEchoesChange(firstValue('echo-unknown-number'), ctx).messages[0]?.customerPhone,
    ).toBe(WA_FIXTURE.customer(5));
  });

  it('skips an echo with no `to` as no_phone', () => {
    const out = parseEchoesChange(
      {
        message_echoes: [
          { from: '971500000100', id: 'wamid.E', timestamp: '1780000000', type: 'text' },
        ],
      },
      ctx,
    );
    expect(out.messages).toEqual([]);
    expect(out.skipped).toEqual({ no_phone: 1 });
  });

  it('the same wamid in an echo and in history parses to the same id and text', () => {
    const echo = parseEchoesChange(firstValue('echo-same-as-history'), ctx).messages[0];
    const hist = parseHistoryChange(firstValue('history-chunk-1'), ctx).entries[0]?.threads[0]
      ?.messages[1];
    expect(echo?.waMessageId).toBe(hist?.waMessageId);
    expect(echo?.text).toBe(hist?.text);
    expect(echo?.direction).toBe('out');
    expect(hist?.direction).toBe('out');
  });
});

describe('parseHistoryChange', () => {
  it('reads chunk 1: metadata, direction from the thread id, a media placeholder, a group skipped', () => {
    const out = parseHistoryChange(firstValue('history-chunk-1'), ctx);
    expect(out.entries).toHaveLength(1);
    const entry = out.entries[0];
    expect(entry).toMatchObject({ phase: 0, chunkOrder: 1, progress: 30, errors: [] });
    expect(entry?.threads.map((t) => t.customerPhone)).toEqual([
      WA_FIXTURE.customer(1),
      WA_FIXTURE.customer(2),
    ]);
    const first = entry?.threads[0]?.messages;
    expect(first?.map((m) => m.direction)).toEqual(['in', 'out']);
    expect(first?.every((m) => m.customerPhone === WA_FIXTURE.customer(1))).toBe(true);
    expect(entry?.threads[1]?.messages[0]).toMatchObject({
      type: 'other',
      text: null,
      direction: 'in',
    });
    expect(out.skipped).toEqual({ no_phone: 1 }); // the group thread
    expect(out.loose).toEqual([]);
  });

  it('reads chunk 2: a thread without an id is skipped, the shared wamid keeps its own id', () => {
    const out = parseHistoryChange(firstValue('history-chunk-2'), ctx);
    expect(out.entries[0]).toMatchObject({ phase: 1, chunkOrder: 2, progress: 70 });
    expect(out.entries[0]?.threads).toHaveLength(2); // C3 and C1
    expect(out.skipped).toEqual({ no_phone: 1 });
    expect(out.entries[0]?.threads[1]?.messages[0]?.waMessageId).toBe('wamid.F3B_live_known_1');
  });

  it('reads chunk 3 as complete', () => {
    expect(parseHistoryChange(firstValue('history-chunk-3'), ctx).entries[0]?.progress).toBe(100);
  });

  it('reads the media follow-up from messages[] directly (A5), as a customer message', () => {
    const out = parseHistoryChange(firstValue('history-media-followup'), ctx);
    expect(out.entries).toEqual([]);
    expect(out.loose).toHaveLength(1);
    expect(out.loose[0]).toMatchObject({
      waMessageId: 'wamid.F3B_hist_media_1',
      direction: 'in',
      customerPhone: WA_FIXTURE.customer(2),
      type: 'image',
      text: 'Before and after',
    });
  });

  it('a follow-up from the business number with no customer is an upgrade, not a new chat', () => {
    const out = parseHistoryChange(
      {
        metadata: { display_phone_number: '971500000100', phone_number_id: '1' },
        messages: [{ from: '971500000100', id: 'wamid.B', timestamp: '1780000000', type: 'image' }],
      },
      ctx,
    );
    expect(out.loose).toEqual([]);
    expect(out.skipped).toEqual({});
    expect(out.upgrades).toEqual([{ waMessageId: 'wamid.B', type: 'image', text: null }]);
  });

  it('a follow-up from the business number names the customer in `to` and is outbound', () => {
    const out = parseHistoryChange(
      {
        metadata: { display_phone_number: '971500000100', phone_number_id: '1' },
        messages: [
          {
            from: '971500000100',
            to: '971500000002',
            id: 'wamid.B',
            timestamp: '1780000000',
            type: 'image',
            image: { caption: 'Sent' },
          },
        ],
      },
      ctx,
    );
    expect(out.upgrades).toEqual([]);
    expect(out.loose[0]).toMatchObject({
      direction: 'out',
      customerPhone: '+971500000002',
      type: 'image',
      text: 'Sent',
    });
  });

  it('reads the declined error code and no threads', () => {
    const out = parseHistoryChange(firstValue('history-declined'), ctx);
    expect(out.entries[0]).toMatchObject({ errors: [2593109], threads: [], progress: null });
  });

  it('reads another error code as is', () => {
    expect(parseHistoryChange(firstValue('history-error-other'), ctx).entries[0]?.errors).toEqual([
      2593999,
    ]);
  });

  it('clamps progress, tolerates string numbers and junk, and ignores reactions inside history', () => {
    const out = parseHistoryChange(
      {
        history: [
          { metadata: { phase: '1', chunk_order: '9', progress: 250 }, threads: [] },
          'junk',
          {
            metadata: { progress: -4 },
            threads: [
              null,
              {
                id: '971500000001',
                messages: [
                  {
                    from: '971500000001',
                    id: 'wamid.R',
                    timestamp: '1779000000',
                    type: 'reaction',
                  },
                  { nope: true },
                ],
              },
            ],
          },
        ],
      },
      ctx,
    );
    expect(out.entries.map((e) => [e.phase, e.chunkOrder, e.progress])).toEqual([
      [1, 9, 100],
      [null, null, 0],
    ]);
    expect(out.skipped).toEqual({ bad_item: 3 });
    expect(out.ignored).toEqual({ reaction: 1 });
  });
});

describe('parseStateSync', () => {
  it('reads an added contact with its full name', () => {
    const out = parseStateSync(firstValue('state-sync-add-existing'));
    expect(out.contacts).toEqual([
      { customerPhone: WA_FIXTURE.customer(1), name: 'Layla Hassan', action: 'add' },
    ]);
  });

  it('reads a removal', () => {
    expect(parseStateSync(firstValue('state-sync-remove')).contacts[0]?.action).toBe('remove');
  });

  it('prefers full_name, falls back to first_name, skips no phone, ignores other types and actions', () => {
    const out = parseStateSync({
      state_sync: [
        {
          type: 'contact',
          action: 'add',
          contact: { first_name: 'Sam', phone_number: '971500000002' },
        },
        { type: 'contact', action: 'add', contact: { full_name: 'No Phone', username: 'x' } },
        { type: 'group', action: 'add', contact: {} },
        { type: 'contact', action: 'archive', contact: { phone_number: '971500000003' } },
        'junk',
      ],
    });
    expect(out.contacts).toEqual([
      { customerPhone: WA_FIXTURE.customer(2), name: 'Sam', action: 'add' },
    ]);
    expect(out.skipped).toEqual({ no_phone: 1, bad_item: 1 });
    expect(out.ignored).toEqual({ not_contact: 1, unknown_action: 1 });
  });
});

describe('parseAccountUpdate', () => {
  const au = (name: string) => {
    const c = changesOf(name)[0];
    if (!c) throw new Error('no change');
    return parseAccountUpdate(c.wabaId, c.value);
  };

  it('reads a partner removal with its disconnection reason', () => {
    expect(au('account-update-primary-inactivity')).toEqual({
      event: 'PARTNER_REMOVED',
      wabaCandidates: [WA_FIXTURE.waba1],
      reason: 'PRIMARY_INACTIVITY',
      initiatedBy: 'SYSTEM',
      banState: null,
    });
    expect(au('account-update-companion-inactivity')?.reason).toBe('COMPANION_INACTIVITY');
    expect(au('account-update-account-disconnected')).toMatchObject({
      reason: 'ACCOUNT_DISCONNECTED',
      initiatedBy: 'USER',
    });
  });

  it('a removal without disconnection_info has no reason', () => {
    expect(au('account-update-no-disconnection-info')).toMatchObject({
      reason: null,
      initiatedBy: null,
    });
  });

  it('offers waba_info.waba_id before the entry id when they differ (A9)', () => {
    expect(au('account-update-partner-removed-entry-differs')?.wabaCandidates).toEqual([
      WA_FIXTURE.waba1,
      '299999999999999',
    ]);
  });

  it('events without waba_info are about the entry id', () => {
    for (const n of [
      'account-update-reconnected',
      'account-update-offboarded',
      'account-update-deleted',
      'account-update-restriction',
      'account-update-violation',
    ]) {
      expect(au(n)?.wabaCandidates, n).toEqual([WA_FIXTURE.waba1]);
    }
    expect(au('account-update-reconnected')?.event).toBe('ACCOUNT_RECONNECTED');
  });

  it('reads the ban state of DISABLED_UPDATE', () => {
    expect(au('account-update-disabled-update')?.banState).toBe('DISABLE');
    expect(au('account-update-disabled-reinstate')?.banState).toBe('REINSTATE');
  });

  it('is null without an event name, and refuses event names that are not plain codes', () => {
    expect(parseAccountUpdate('1', {})).toBeNull();
    expect(parseAccountUpdate('1', { event: 'bad event!' })).toBeNull();
    expect(parseAccountUpdate('1', { event: 5 })).toBeNull();
  });
});
