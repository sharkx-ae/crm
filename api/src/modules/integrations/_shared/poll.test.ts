import { describe, expect, it } from 'vitest';
import { LeadApiError } from './api-error.ts';
import { worstOf } from './health.ts';
import { collapseFieldKeys, collapseName, defaultTarget } from './names.ts';
import {
  MAX_BACKFILL_MS,
  noteOf,
  POLL_OVERLAP_MS,
  pollForms,
  pollWindow,
  sliceWindow,
} from './poll.ts';

// F9b T6: the pure parts of the polled-platform kit: the window, names, and the isolated loop.
const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);

describe('pollWindow', () => {
  const createdAt = at('2026-12-01T00:00:00Z');

  it('a first run reads from the day the connection was made', () => {
    const w = pollWindow({ cursor: null, createdAt, now: at('2026-12-01T06:00:00Z') });
    expect(w.from).toEqual(createdAt);
    expect(w.to).toEqual(at('2026-12-01T06:00:00Z'));
    expect(w.backfill).toBe(false);
  });

  it('never reaches back further than 14 days, even for an old connection', () => {
    const now = at('2026-12-30T00:00:00Z');
    expect(pollWindow({ cursor: null, createdAt, now }).from.getTime()).toBe(
      now.getTime() - MAX_BACKFILL_MS,
    );
  });

  it('a normal run starts one overlap before the cursor (late or skewed leads are caught)', () => {
    const cursor = at('2026-12-02T10:00:00Z');
    const w = pollWindow({ cursor, createdAt, now: at('2026-12-02T10:15:00Z') });
    expect(w.from.getTime()).toBe(cursor.getTime() - POLL_OVERLAP_MS);
    expect(w.backfill).toBe(false);
  });

  it('the backfill flag means two sweep periods behind: 20 minutes is a normal late run, 40 is a gap', () => {
    const now = at('2026-12-02T10:40:00Z');
    expect(pollWindow({ cursor: at('2026-12-02T10:20:00Z'), createdAt, now }).backfill).toBe(false);
    expect(pollWindow({ cursor: at('2026-12-02T10:00:00Z'), createdAt, now }).backfill).toBe(true);
  });

  it('after downtime the window is the gap: from the old cursor, marked as a backfill', () => {
    const cursor = at('2026-12-02T10:00:00Z');
    const now = at('2026-12-05T10:00:00Z');
    const w = pollWindow({ cursor, createdAt, now });
    expect(w.from.getTime()).toBe(cursor.getTime() - POLL_OVERLAP_MS);
    expect(w.to).toEqual(now);
    expect(w.backfill).toBe(true);
  });

  it('a cursor older than 14 days is capped; a cursor before the connection existed is not used', () => {
    const now = at('2026-12-30T00:00:00Z');
    expect(pollWindow({ cursor: at('2026-12-01T00:00:00Z'), createdAt, now }).from.getTime()).toBe(
      now.getTime() - 14 * DAY,
    );
    const young = at('2026-12-29T00:00:00Z');
    expect(pollWindow({ cursor: at('2026-12-01T00:00:00Z'), createdAt: young, now }).from).toEqual(
      young,
    );
  });
});

describe('sliceWindow', () => {
  it('a short window is one slice, exactly as it was', () => {
    const w = { from: at('2026-12-02T10:00:00Z'), to: at('2026-12-02T10:15:00Z') };
    expect(sliceWindow(w)).toEqual([w]);
  });

  it('a long window is cut into days that follow each other, each later one starting a minute early', () => {
    const w = { from: at('2026-12-01T00:00:00Z'), to: at('2026-12-03T12:00:00Z') };
    const slices = sliceWindow(w);
    expect(slices).toHaveLength(3);
    expect(slices[0]).toEqual({ from: w.from, to: at('2026-12-02T00:00:00Z') });
    expect(slices[1]).toEqual({ from: at('2026-12-01T23:59:00Z'), to: at('2026-12-03T00:00:00Z') });
    expect(slices[2]).toEqual({ from: at('2026-12-02T23:59:00Z'), to: w.to });
  });

  it('covers every moment: no slice leaves a hole after the one before it', () => {
    const w = { from: at('2026-11-20T03:17:00Z'), to: at('2026-12-04T09:41:00Z') };
    const slices = sliceWindow(w);
    expect(slices[0]?.from).toEqual(w.from);
    expect(slices.at(-1)?.to).toEqual(w.to);
    for (let i = 1; i < slices.length; i++) {
      expect((slices[i]?.from.getTime() ?? 0) <= (slices[i - 1]?.to.getTime() ?? 0)).toBe(true);
    }
  });

  it('an empty window is still one slice (one call, nothing lost)', () => {
    const w = { from: at('2026-12-02T10:00:00Z'), to: at('2026-12-02T10:00:00Z') };
    expect(sliceWindow(w)).toEqual([w]);
  });
});

describe('names and field types', () => {
  it('FIRST_NAME and LAST_NAME become one FULL_NAME answer in the first one’s place', () => {
    const out = collapseName([
      { name: 'EMAIL', value: 'a@example.test' },
      { name: 'FIRST_NAME', value: 'Layla' },
      { name: 'Budget', value: '2M' },
      { name: 'LAST_NAME', value: 'Mansour' },
    ]);
    expect(out).toEqual([
      { name: 'EMAIL', value: 'a@example.test' },
      { name: 'FULL_NAME', value: 'Layla Mansour' },
      { name: 'Budget', value: '2M' },
    ]);
  });

  it('whichever of the two is there becomes the name: a lead that answered only one, or a form that asks for only one', () => {
    expect(collapseName([{ name: 'FIRST_NAME', value: 'Layla' }])).toEqual([
      { name: 'FULL_NAME', value: 'Layla' },
    ]);
    expect(
      collapseName([
        { name: 'EMAIL', value: 'a@example.test' },
        { name: 'LAST_NAME', value: 'Mansour' },
      ]),
    ).toEqual([
      { name: 'EMAIL', value: 'a@example.test' },
      { name: 'FULL_NAME', value: 'Mansour' },
    ]);
  });

  it('a form that already has FULL_NAME, or no name field at all, is left as it is', () => {
    const none = [{ name: 'EMAIL', value: 'a@example.test' }];
    expect(collapseName(none)).toEqual(none);
    const both = [
      { name: 'FULL_NAME', value: 'Layla Mansour' },
      { name: 'FIRST_NAME', value: 'Layla' },
      { name: 'LAST_NAME', value: 'Mansour' },
    ];
    expect(collapseName(both)).toEqual(both);
  });

  it('joins a missing half without a stray space', () => {
    expect(
      collapseName([
        { name: 'FIRST_NAME', value: 'Layla' },
        { name: 'LAST_NAME', value: ' ' },
      ]),
    ).toEqual([{ name: 'FULL_NAME', value: 'Layla' }]);
  });

  it('the mapping keys follow the same rule, so a mapping always matches the answers', () => {
    expect(
      collapseFieldKeys([
        { key: 'FIRST_NAME', type: 'FIRST_NAME' },
        { key: 'LAST_NAME', type: 'LAST_NAME' },
        { key: 'EMAIL', type: 'EMAIL' },
      ]),
    ).toEqual([
      { key: 'FULL_NAME', type: 'FULL_NAME' },
      { key: 'EMAIL', type: 'EMAIL' },
    ]);
  });

  it('a form with only one of the two name questions still maps its name; with neither, nothing changes', () => {
    expect(collapseFieldKeys([{ key: 'FIRST_NAME', type: 'FIRST_NAME' }])).toEqual([
      { key: 'FULL_NAME', type: 'FULL_NAME' },
    ]);
    const none = [{ key: 'EMAIL', type: 'EMAIL' }];
    expect(collapseFieldKeys(none)).toEqual(none);
  });

  it('the answers and the mapping always agree, for every mix of name questions and answers', () => {
    const mixes: string[][] = [['FIRST_NAME'], ['LAST_NAME'], ['FIRST_NAME', 'LAST_NAME']];
    for (const names of mixes) {
      const keys = collapseFieldKeys(names.map((k) => ({ key: k, type: k }))).map((f) => f.key);
      for (const answered of mixes.flatMap((m) => [m, m.slice(0, 1)])) {
        if (!answered.every((a) => names.includes(a))) continue;
        const answers = collapseName(answered.map((name) => ({ name, value: 'X' }))).map(
          (a) => a.name,
        );
        for (const a of answers) expect(keys).toContain(a);
      }
    }
  });

  it('maps field types to name, email, phone, else a custom answer', () => {
    expect(defaultTarget('FULL_NAME')).toBe('name');
    expect(defaultTarget('email')).toBe('email');
    expect(defaultTarget('PHONE_NUMBER')).toBe('phone');
    expect(defaultTarget('COMPANY_NAME')).toBe('custom');
    expect(defaultTarget(null)).toBe('custom');
  });
});

describe('pollForms', () => {
  const transient = (e: unknown) => e instanceof LeadApiError && e.kind === 'unavailable';
  const classify = async (e: unknown) => {
    if (e instanceof LeadApiError && e.kind === 'auth') return { why: 'access', stop: true };
    if (e instanceof LeadApiError) return { why: e.kind };
    throw e;
  };
  const ok = async () => ({ created: true });

  it('ingests every lead of every unit and counts only new ones', async () => {
    const seen: string[] = [];
    const out = await pollForms<string, string>({
      units: ['a', 'b'],
      fetch: async (u) => ({ items: [`${u}1`, `${u}2`] }),
      ingest: async (l) => {
        seen.push(l);
        return { created: l !== 'a2' };
      },
      isTransient: transient,
      classify,
    });
    expect(seen).toEqual(['a1', 'a2', 'b1', 'b2']);
    expect(out).toMatchObject({ ingested: 3, transient: null, stopped: false, skipped: {} });
  });

  it('a unit that fails for a moment does not stop the others; the error is kept for the caller', async () => {
    const boom = new LeadApiError('unavailable');
    const out = await pollForms<string, string>({
      units: ['a', 'b', 'c'],
      fetch: async (u) => {
        if (u === 'a') throw boom;
        return { items: [`${u}1`] };
      },
      ingest: ok,
      isTransient: transient,
      classify,
    });
    expect(out.ingested).toBe(2);
    expect(out.transient).toBe(boom);
    expect(out.skipped).toEqual({ unavailable: 1 });
  });

  it('a refusal that is final is counted and the rest goes on; a refused token stops everything', async () => {
    const refused = await pollForms<string, string>({
      units: ['a', 'b', 'c'],
      fetch: async (u) => {
        if (u === 'a') throw new LeadApiError('permission');
        return { items: [`${u}1`] };
      },
      ingest: ok,
      isTransient: transient,
      classify,
    });
    expect(refused).toMatchObject({ ingested: 2, skipped: { permission: 1 }, stopped: false });

    const stopped = await pollForms<string, string>({
      units: ['a', 'b'],
      fetch: async (u) => {
        if (u === 'b') throw new LeadApiError('auth');
        return { items: [`${u}1`] };
      },
      ingest: ok,
      isTransient: transient,
      classify,
    });
    expect(stopped).toMatchObject({ ingested: 1, skipped: { access: 1 }, stopped: true });
  });

  it('one lead the ingest refuses does not hold back the next; an unknown fault ends the run', async () => {
    const out = await pollForms<string, string>({
      units: ['a'],
      fetch: async () => ({ items: ['x', 'y'] }),
      ingest: async (l) => {
        if (l === 'x') throw new LeadApiError('rejected');
        return { created: true };
      },
      isTransient: transient,
      classify,
    });
    expect(out).toMatchObject({ ingested: 1, skipped: { rejected: 1 } });

    await expect(
      pollForms<string, string>({
        units: ['a'],
        fetch: async () => ({ items: ['x'] }),
        ingest: async () => {
          throw new Error('database is down');
        },
        isTransient: transient,
        classify,
      }),
    ).rejects.toThrow('database is down');
  });

  it('a unit with more than could be read is ingested and counted as unfinished', async () => {
    const out = await pollForms<string, string>({
      units: ['a'],
      fetch: async () => ({ items: ['x', 'y'], incomplete: 'truncated' }),
      ingest: ok,
      isTransient: transient,
      classify,
    });
    expect(out).toMatchObject({
      ingested: 2,
      skipped: { truncated: 1 },
      stopped: false,
      transient: null,
    });
  });

  it('notes are integer counts only', () => {
    expect(noteOf({})).toBeNull();
    expect(noteOf({ unavailable: 2, leads_permission: 1 })).toBe(
      'unavailable:2,leads_permission:1',
    );
  });
});

describe('worstOf', () => {
  it('picks broken before attention before not connected before connected', () => {
    const c = { status: 'connected' as const };
    const n = { status: 'needs_attention' as const };
    const b = { status: 'broken' as const };
    expect(worstOf([c, n, b])).toBe(b);
    expect(worstOf([c, n])).toBe(n);
    expect(worstOf([c])).toBe(c);
    expect(() => worstOf([])).toThrow();
  });
});
