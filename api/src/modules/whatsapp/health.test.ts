import { describe, expect, it } from 'vitest';
import { waFixtureJson } from '../../../tests/helpers/whatsapp.ts';
import { waHealthReason } from '../../contracts/whatsapp.ts';
import { renderTemplate } from '../../lib/email/templates/index.ts';
import { healthNote, mapAccountEvent, mapProbeRefusal, RECOVERABLE } from './health.ts';
import { parseAccountUpdate, parseEnvelope } from './payload.ts';

// F3b T10, no database: the event and probe mappings of plan §7.7 and §7.8, from the hand-built fixtures.
function target(fixture: string) {
  const env = parseEnvelope(waFixtureJson(fixture));
  const change = env.ok ? env.changes[0] : undefined;
  if (!change) throw new Error(`${fixture} has no change`);
  const parsed = parseAccountUpdate(change.wabaId, change.value);
  if (!parsed) throw new Error(`${fixture} is not an account_update`);
  return mapAccountEvent(parsed);
}
const set = (health: 'needs_attention' | 'broken', reason: string) => ({
  kind: 'set',
  health,
  reason,
});

describe('mapAccountEvent (plan §7.8)', () => {
  it.each([
    ['account-update-account-disconnected', set('needs_attention', 'disconnected')],
    ['account-update-primary-inactivity', set('needs_attention', 'inactivity')],
    ['account-update-companion-inactivity', set('needs_attention', 'companion_inactivity')],
    ['account-update-no-disconnection-info', set('needs_attention', 'disconnected')],
    ['account-update-offboarded', set('needs_attention', 'offboarded')],
    ['account-update-restriction', set('needs_attention', 'restricted')],
    ['account-update-violation', set('needs_attention', 'restricted')],
    ['account-update-disabled-update', set('needs_attention', 'restricted')],
    ['account-update-deleted', set('broken', 'deleted')],
    ['account-update-reconnected', { kind: 'recover' }],
    ['account-update-disabled-reinstate', { kind: 'recover' }], // a ban lifted is a recovery, not a restriction
    ['account-update-partner-removed-entry-differs', set('needs_attention', 'disconnected')],
  ])('%s', (fixture, expected) => {
    expect(target(fixture)).toEqual(expected);
  });

  it('maps the remaining removal reasons and treats an unknown reason as disconnected', () => {
    const removed = (reason: string | null) =>
      mapAccountEvent({ event: 'PARTNER_REMOVED', reason, banState: null });
    expect(removed('USER_RE_REGISTERED')).toEqual(set('needs_attention', 're_registered'));
    expect(removed('CHANGE_NUMBER')).toEqual(set('needs_attention', 'number_changed'));
    expect(removed('BUSINESS_DOWNGRADE')).toEqual(set('needs_attention', 'downgraded'));
    expect(removed('SOMETHING_NEW')).toEqual(set('needs_attention', 'disconnected'));
  });

  it('PARTNER_ADDED recovers; every other event does nothing', () => {
    expect(mapAccountEvent({ event: 'PARTNER_ADDED', reason: null, banState: null })).toEqual({
      kind: 'recover',
    });
    for (const event of [
      'AD_ACCOUNT_LINKED',
      'PARTNER_APP_INSTALLED',
      'CALLING_TIER_UPDATE',
      'X',
    ]) {
      expect(mapAccountEvent({ event, reason: null, banState: null }), event).toEqual({
        kind: 'none',
      });
    }
  });

  it('only reasons an event can clear are recoverable (not tokens, permissions, deletion or downgrade)', () => {
    for (const r of [
      'token_rejected',
      'token_expired',
      'token_expiring',
      'permission_removed',
      'deleted',
      'downgraded',
    ] as const) {
      expect(RECOVERABLE).not.toContain(r);
    }
    for (const r of RECOVERABLE) expect(waHealthReason.options).toContain(r);
  });
});

describe('mapProbeRefusal (plan §7.7, Graph codes are a guess: ledger A11)', () => {
  it('maps 190 to a rejected token, and 10, 200-299 and 100/33 to a removed permission', () => {
    expect(mapProbeRefusal(190, null)).toEqual(set('broken', 'token_rejected'));
    for (const code of [10, 200, 250, 299]) {
      expect(mapProbeRefusal(code, null), String(code)).toEqual(
        set('broken', 'permission_removed'),
      );
    }
    expect(mapProbeRefusal(100, 33)).toEqual(set('broken', 'permission_removed'));
  });

  it('leaves everything else alone', () => {
    for (const [code, sub] of [
      [100, 36007],
      [100, null],
      [4, null],
      [300, null],
      [null, null],
    ] as const) {
      expect(mapProbeRefusal(code, sub), `${code}/${sub}`).toEqual({ kind: 'none' });
    }
  });
});

describe('healthNote and the alert email', () => {
  it('has an English sentence for every reason, with no digits that look like a number', () => {
    for (const reason of waHealthReason.options) {
      const note = healthNote(reason);
      expect(note.length, reason).toBeGreaterThan(20);
      expect(note, reason).not.toMatch(/\d{5,}|\+\d/);
    }
  });

  it('the connection_issue email renders for every reason and state with no phone, name or message', () => {
    for (const reason of waHealthReason.options) {
      for (const state of ['needs_attention', 'broken'] as const) {
        const out = renderTemplate('connection_issue', 'en', {
          projectName: 'Acme Real Estate',
          state,
          reasonKey: reason,
          reconnectUrlPath: '/p/11111111-1111-4111-8111-111111111111/integrations',
        });
        for (const part of [out.subject, out.text, out.html]) {
          expect(part).not.toMatch(/undefined|\[object|null/);
          expect(part).not.toMatch(/\+971|9715\d{8}/);
        }
        expect(out.text).toContain('Acme Real Estate');
      }
    }
  });
});
