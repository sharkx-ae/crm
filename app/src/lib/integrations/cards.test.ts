import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HubCard } from '../../contracts/hub.ts';
import {
  canDisconnect,
  cardLine,
  connectionFilterCount,
  deleteSentence,
  filterConnections,
  last4,
  NO_CONNECTION_FILTER,
  noteText,
  numberName,
  ORDER,
  orderCards,
  platformOf,
  reasonText,
  reconnectOnWeb,
} from './cards.ts';

const card = (over: Partial<HubCard> = {}): HubCard => ({
  platform: 'meta',
  release: 'live',
  status: 'connected',
  accountLabel: 'Skyline Residences',
  lastDataAt: '2026-11-25T09:00:00.000Z',
  note: null,
  connectEnabled: true,
  reasonKey: null,
  ...over,
});
const ago = () => '4 min ago';

describe('the cards', () => {
  it("come in the web's order whatever order the api sends, an unknown platform last", () => {
    const sent = [...ORDER].reverse().map((platform) => ({ platform }));
    expect(orderCards(sent).map((c) => c.platform)).toEqual([...ORDER]);
    expect(platformOf('meta')).toBe('meta');
    expect(platformOf('nope')).toBeNull();
  });

  it('say their note first, else why they cannot be connected, else the account and the last lead', () => {
    expect(cardLine(card({ note: 'expires_in_3_days' }), ago)).toBe(
      'The sign-in ends in 3 days. Select Reconnect to renew it.',
    );
    expect(cardLine(card({ connectEnabled: false, reasonKey: 'awaiting' }), ago)).toBe(
      'Coming soon.',
    );
    expect(cardLine(card(), ago)).toBe(
      `Skyline Residences · ${'Last lead 4 min ago'.replaceAll(' ', '\u00a0')}`,
    );
    expect(cardLine(card({ accountLabel: null, lastDataAt: null }), ago)).toBeNull();
  });

  it('know only the notes and reasons the web knows, and say nothing for another key', () => {
    expect(noteText('token_expired')).toBe(
      'This sign-in has ended. Select Reconnect to sign in again.',
    );
    expect(noteText('something_new')).toBeNull();
    expect(noteText(null)).toBeNull();
    expect(reasonText('awaiting')).toBe('Coming soon.');
    expect(reasonText('constructor')).toBeNull();
    expect(reasonText(null)).toBeNull();
  });

  it('can be disconnected when it is one of the five and is not already off; WhatsApp is by number', () => {
    expect(canDisconnect({ platform: 'meta', status: 'connected' })).toBe(true);
    expect(canDisconnect({ platform: 'tiktok', status: 'broken' })).toBe(true);
    expect(canDisconnect({ platform: 'google', status: 'not_connected' })).toBe(false);
    for (const platform of ['whatsapp', 'website', 'csv'] as const) {
      expect(canDisconnect({ platform, status: 'connected' }), platform).toBe(false);
    }
  });
});

describe('WhatsApp numbers', () => {
  it('are named by their label or their number, and end in four digits', () => {
    expect(numberName({ label: 'Sales line', phoneE164: '+971500000100' })).toBe('Sales line');
    expect(numberName({ label: '  ', phoneE164: '+971500000100' })).toBe('+971500000100');
    expect(numberName({ label: null, phoneE164: '+971500000100' })).toBe('+971500000100');
    expect(last4('+971 50 000 0100')).toBe('0100');
  });

  it('say what a delete removes, with the right word for one', () => {
    expect(deleteSentence({ chats: 38, messages: 1204, files: 96, contacts: 31 })).toBe(
      'This removes 38 chats, 1,204 messages, 96 files and 31 contacts. This cannot be undone.',
    );
    expect(deleteSentence({ chats: 1, messages: 1, files: 0, contacts: 1 })).toBe(
      'This removes 1 chat, 1 message, 0 files and 1 contact. This cannot be undone.',
    );
  });
});

describe('the Connections filters', () => {
  const rows = [
    { projectId: 'a', platform: 'meta' as const, status: 'broken' as const },
    { projectId: 'a', platform: 'google' as const, status: 'needs_attention' as const },
    { projectId: 'b', platform: 'meta' as const, status: 'connected' as const },
  ];
  it('narrow by client project, connector and status together, and count what is set', () => {
    expect(filterConnections(rows, NO_CONNECTION_FILTER)).toHaveLength(3);
    expect(filterConnections(rows, { ...NO_CONNECTION_FILTER, projectId: 'a' })).toHaveLength(2);
    expect(
      filterConnections(rows, { projectId: 'a', platform: 'meta', status: null }),
    ).toHaveLength(1);
    expect(
      filterConnections(rows, { projectId: null, platform: null, status: 'connected' }),
    ).toHaveLength(1);
    expect(connectionFilterCount(NO_CONNECTION_FILTER)).toBe(0);
    expect(connectionFilterCount({ projectId: 'a', platform: null, status: 'broken' })).toBe(2);
  });
});

describe('reconnecting a broken connection (M23-33)', () => {
  it('is said to be on the web for the sign-in connectors that are broken or need attention, while the app cannot sign in', () => {
    for (const platform of ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'] as const) {
      expect(reconnectOnWeb({ platform, status: 'broken', connectEnabled: true })).toBe(true);
      expect(reconnectOnWeb({ platform, status: 'needs_attention', connectEnabled: true })).toBe(
        true,
      );
    }
  });

  it('is not said for a healthy or never connected one, or one that is not a sign-in', () => {
    expect(reconnectOnWeb({ platform: 'meta', status: 'connected', connectEnabled: true })).toBe(
      false,
    );
    expect(
      reconnectOnWeb({ platform: 'meta', status: 'not_connected', connectEnabled: true }),
    ).toBe(false);
    expect(reconnectOnWeb({ platform: 'website', status: 'broken', connectEnabled: true })).toBe(
      false,
    );
    expect(reconnectOnWeb({ platform: 'whatsapp', status: 'broken', connectEnabled: true })).toBe(
      false,
    );
    expect(reconnectOnWeb({ platform: 'meta', status: 'broken', connectEnabled: false })).toBe(
      false,
    );
  });

  it('the connector screen shows the sentence through its sign-in part (M16 S2)', () => {
    // Drawn in connector-screen.test.ts; here only that the screen and the offer still go by this rule.
    expect(readFileSync('src/app/integrations/[platform].tsx', 'utf8')).toContain(
      'signInOffer(card',
    );
    expect(readFileSync('src/lib/integrations/sign-in.ts', 'utf8')).toContain(
      'reconnectOnWeb(card)',
    );
  });
});
