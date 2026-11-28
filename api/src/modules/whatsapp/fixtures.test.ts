import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { describe, expect, it } from 'vitest';
import {
  graphFixture,
  WA_FIXTURE,
  waFixture,
  waFixtureJson,
  webhookFixture,
} from '../../../tests/helpers/whatsapp.ts';

// F3b (plan §9.1, R4): the new hand-built fixtures are sound. The F3a fixtures (`+1 555 010 xxxx`) are left alone: those
// numbers are not valid for libphonenumber, which is why the F3b linking tests cannot use them.
const root = join(import.meta.dirname, '..', '..', '..', 'tests', 'fixtures', 'whatsapp');
const F3A = new Set([
  'account-update-partner-removed',
  'batched-two-changes',
  'history',
  'messages-arabic',
  'messages-text',
  'smb-message-echoes',
]);
const names = readdirSync(join(root, 'webhooks'))
  .map((f) => f.replace(/\.json$/, ''))
  .filter((n) => !F3A.has(n))
  .sort();

type Json = null | string | number | boolean | Json[] | { [k: string]: Json };
const PHONE_KEYS = new Set([
  'from',
  'to',
  'wa_id',
  'phone_number',
  'recipient_id',
  'display_phone_number',
]);

function walk(
  v: Json,
  visit: (key: string, value: Json, parent: { [k: string]: Json }) => void,
): void {
  if (Array.isArray(v)) {
    for (const x of v) walk(x, visit);
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      visit(k, x, v);
      walk(x, visit);
    }
  }
}

describe('F3b webhook fixtures', () => {
  it('covers every fixture the plan lists', () => {
    for (const n of [
      'history-chunk-1',
      'history-chunk-2',
      'history-chunk-3',
      'history-media-followup',
      'history-declined',
      'history-error-other',
      'echo-known',
      'echo-unknown-number',
      'echo-same-as-history',
      'messages-known-open',
      'messages-unknown',
      'messages-known-closed',
      'messages-two-numbers-same-customer',
      'messages-statuses',
      'messages-reaction',
      'messages-media',
      'messages-unknown-type',
      'messages-no-phone',
      'messages-edit-revoke',
      'state-sync-add-existing',
      'state-sync-remove',
      'account-update-primary-inactivity',
      'account-update-companion-inactivity',
      'account-update-account-disconnected',
      'account-update-offboarded',
      'account-update-reconnected',
      'account-update-restriction',
      'account-update-deleted',
      'account-update-unknown-waba',
      'account-update-no-disconnection-info',
      'account-update-violation',
      'account-update-disabled-update',
      'account-update-disabled-reinstate',
      'account-update-partner-removed-entry-differs',
      'unknown-number',
      'object-page',
      'bad-envelope',
      'unknown-field',
    ]) {
      expect(names, n).toContain(n);
    }
  });

  it.each(names)('%s is JSON with the webhook envelope (except the deliberately bad one)', (n) => {
    const json = JSON.parse(webhookFixture(n).toString('utf8')) as {
      object: string;
      entry: unknown;
    };
    expect(typeof json.object).toBe('string');
    if (n === 'bad-envelope') expect(Array.isArray(json.entry)).toBe(false);
    else expect(Array.isArray(json.entry)).toBe(true);
  });

  it('every phone number in them is valid for libphonenumber (R4), so linking tests do not pass for the wrong reason', () => {
    let checked = 0;
    for (const n of names) {
      walk(waFixtureJson<Json>(n), (key, value, parent) => {
        const isThreadId = key === 'id' && Array.isArray(parent.messages);
        if (!(PHONE_KEYS.has(key) || isThreadId) || typeof value !== 'string') return;
        if (!/^\d+$/.test(value)) return; // the group id of a thread is deliberately not a number
        const p = parsePhoneNumberFromString(`+${value}`);
        expect(p?.isValid(), `${n}: ${key}=${value}`).toBe(true);
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('a wamid is shared between fixtures only where a test needs the same message twice', () => {
    const seen = new Map<string, string[]>();
    for (const n of names) {
      walk(waFixtureJson<Json>(n), (key, value, parent) => {
        const isMessage = typeof parent.type === 'string' && 'timestamp' in parent;
        if (key === 'id' && isMessage && typeof value === 'string') {
          seen.set(value, [...(seen.get(value) ?? []), n]);
        }
      });
    }
    const shared = [...seen.entries()]
      .filter(([, files]) => new Set(files).size > 1)
      .map(([id, files]) => [id, [...new Set(files)].sort()])
      .sort();
    expect(shared).toEqual(
      [
        ['wamid.F3B_hist_2', ['echo-same-as-history', 'history-chunk-1']],
        ['wamid.F3B_hist_media_1', ['history-chunk-1', 'history-media-followup']],
        ['wamid.F3B_live_known_1', ['history-chunk-2', 'messages-known-open']],
      ].sort(),
    );
  });

  it('chunks carry phase, chunk_order and progress that rise together', () => {
    const chunks = ['history-chunk-1', 'history-chunk-2', 'history-chunk-3'].map(
      (n) =>
        waFixtureJson<{
          entry: { changes: { value: { history: { metadata: Record<string, number> }[] } }[] }[];
        }>(n).entry[0]?.changes[0]?.value.history[0]?.metadata,
    );
    expect(chunks.map((m) => m?.phase)).toEqual([0, 1, 2]);
    expect(chunks.map((m) => m?.chunk_order)).toEqual([1, 2, 3]);
    expect(chunks.map((m) => m?.progress)).toEqual([30, 70, 100]);
  });

  it('the declined fixture carries error 2593109 and the other error does not', () => {
    const code = (n: string) =>
      waFixtureJson<{
        entry: { changes: { value: { history: { errors: { code: number }[] }[] } }[] }[];
      }>(n).entry[0]?.changes[0]?.value.history[0]?.errors[0]?.code;
    expect(code('history-declined')).toBe(2593109);
    expect(code('history-error-other')).not.toBe(2593109);
  });
});

describe('waFixture retargeting', () => {
  it('replaces the WABA, the phone number ids and the wamid prefix, and nothing else', () => {
    const out = waFixture('messages-two-numbers-same-customer', {
      nonce: 'n1',
      waba2: '500',
      phoneNumberId2: '600',
    }).toString('utf8');
    expect(out).toContain('"id":"500"');
    expect(out).toContain('"phone_number_id":"600"');
    expect(out).toContain('wamid.F3B_n1_live_two_1');
    expect(out).not.toContain(WA_FIXTURE.waba2);
    expect(out).toContain(WA_FIXTURE.business2); // the display number stays a valid number
    expect(out).toContain('971500000001');
  });

  it('without targets it returns the stored bytes', () => {
    expect(waFixture('messages-unknown').equals(webhookFixture('messages-unknown'))).toBe(true);
  });
});

describe('F3b graph fixtures', () => {
  it('have the shapes the sync and health code will parse', () => {
    expect(graphFixture<{ request_id: string }>('smb-app-data-ok').request_id).toBeTruthy();
    expect(graphFixture<{ is_on_biz_app: boolean }>('phone-number-coex').is_on_biz_app).toBe(true);
    expect(graphFixture<{ is_on_biz_app: boolean }>('phone-number-not-on-app').is_on_biz_app).toBe(
      false,
    );
    const lost = graphFixture<{
      data: { is_valid: boolean; granular_scopes: { scope: string }[] };
    }>('debug-token-lost-waba').data;
    expect(lost.is_valid).toBe(true);
    expect(lost.granular_scopes.map((s) => s.scope)).not.toContain('whatsapp_business_management');
    for (const [n, code] of [
      ['error-token-190', 190],
      ['error-permission-200', 200],
      ['smb-app-data-error-4xx', 131000],
    ] as const) {
      expect(graphFixture<{ error: { code: number } }>(n).error.code, n).toBe(code);
    }
  });
});

describe('fixture README', () => {
  it('says the fixtures are hand-built and not recordings', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(readme).toMatch(/NOT recordings/);
    expect(readme).toMatch(/F3b/);
  });
});
