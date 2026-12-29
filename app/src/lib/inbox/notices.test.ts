import { describe, expect, it } from 'vitest';
import type { InboxNumber } from '../../contracts/inbox.ts';
import { attentionLines, importing } from './notices.ts';

const n = (over: Partial<InboxNumber>): InboxNumber =>
  ({
    id: 'x',
    phoneE164: '+971500000001',
    label: 'Sales',
    syncState: 'done',
    syncPct: 100,
    health: 'connected',
    healthReason: null,
    needsReconnect: false,
    unreadChats: 0,
    ...over,
  }) as InboxNumber;

const words = {
  missed: (x: string) => `missed ${x}`,
  declined: (x: string) => `declined ${x}`,
  unhealthy: (x: string, num: InboxNumber) => `${x}: ${num.healthReason ?? num.health}`,
  more: (k: number) => `and ${k} more`,
};

describe('importing', () => {
  it('lists numbers still syncing, clamps the percentage, and hides a number at 100%', () => {
    const list = importing([
      n({ id: 'a', syncState: 'syncing', syncPct: 42 }),
      n({ id: 'b', syncState: 'syncing', syncPct: 100 }),
      n({ id: 'c', syncState: 'done', syncPct: 50 }),
    ]);
    expect(list).toEqual([{ id: 'a', name: 'Sales', pct: 42 }]);
  });
});

describe('attentionLines', () => {
  it('says nothing when every number is fine', () => {
    expect(attentionLines([n({})], words)).toEqual({ lines: [], overflow: 0 });
  });

  it('names the number and the reason of an unhealthy one, falling back to its health', () => {
    const res = attentionLines(
      [
        n({ id: 'a', health: 'broken', healthReason: 'token_expired' }),
        n({ id: 'b', label: null, health: 'not_connected', healthReason: null }),
      ],
      words,
    );
    expect(res.lines).toEqual(['Sales: token_expired', '+971500000001: not_connected']);
  });

  it('shows three lines at most and counts the rest', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((id) =>
      n({ id, label: id, health: 'broken', healthReason: 'restricted' }),
    );
    const res = attentionLines(many, words);
    expect(res.lines).toHaveLength(3);
    expect(res.overflow).toBe(2);
  });
});
