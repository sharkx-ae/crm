import { describe, expect, it } from 'vitest';
import { buildFalconDemo, falconDemoSql } from './seed-falcon-demo.ts';

const NOW = new Date('2026-12-02T09:00:00.000Z'); // 13:00 in Dubai
const DAY = 24 * 60 * 60 * 1000;
const OFFSET = 4 * 60 * 60 * 1000;
const dubaiDay = (d: Date) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);

describe('Falcon demo data', () => {
  const plan = buildFalconDemo(NOW);
  const perDay = new Map<string, number>();
  for (const l of plan.leads)
    perDay.set(dubaiDay(l.createdAt), (perDay.get(dubaiDay(l.createdAt)) ?? 0) + 1);

  it('is the same every time for the same moment', () => {
    expect(buildFalconDemo(NOW)).toEqual(plan);
  });

  it('covers 3 Nov to today in Dubai days, none in the future', () => {
    for (const l of plan.leads) {
      expect(l.createdAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
    const days = [...perDay.keys()].sort();
    expect(days[0]).toBe('2026-11-03');
    expect(days.at(-1)).toBe('2026-12-02');
  });

  it('puts 0 to 18 leads on a day, with six days close to 15 and a quiet weekend', () => {
    const counts: number[] = [];
    for (let d = 0; d < 30; d++) {
      const day = dubaiDay(new Date(NOW.getTime() - d * DAY));
      counts.push(perDay.get(day) ?? 0);
    }
    expect(Math.min(...counts)).toBe(0);
    expect(Math.max(...counts)).toBeLessThanOrEqual(18);
    const nearFifteen = counts.filter((c) => c >= 14 && c <= 16).length;
    expect(nearFifteen).toBeGreaterThanOrEqual(5);
    expect(nearFifteen).toBeLessThanOrEqual(8);
    expect(counts.filter((c) => c === 0).length).toBeGreaterThanOrEqual(2);
  });

  it('has valid, unique Dubai mobiles and unique names', () => {
    const phones = plan.leads.map((l) => l.phoneE164);
    expect(new Set(phones).size).toBe(phones.length);
    for (const p of phones) expect(p).toMatch(/^\+971(50|52|54|55|56|58)555\d{4}$/);
    expect(new Set(plan.leads.map((l) => l.name)).size).toBe(plan.leads.length);
  });

  it('covers every status, and only a not-qualified lead has a reason', () => {
    for (const s of ['new', 'mql', 'sql', 'not_qualified']) {
      expect(plan.leads.some((l) => l.status === s)).toBe(true);
    }
    for (const l of plan.leads) expect(l.reason !== null).toBe(l.status === 'not_qualified');
  });

  it('has WhatsApp chats in order and never in the future; the newest chat waits for a reply', () => {
    const chatty = plan.leads.filter((l) => l.chat.length > 0);
    expect(chatty.length).toBeGreaterThanOrEqual(80);
    for (const l of chatty) {
      const ts = l.chat.map((m) => m.ts.getTime());
      expect([...ts].sort((a, b) => a - b)).toEqual(ts);
      expect(Math.max(...ts)).toBeLessThanOrEqual(NOW.getTime());
    }
    for (const l of plan.leads.slice(0, 3)) {
      if (l.chat.length > 0) expect(l.chat.at(-1)?.dir).toBe('in');
    }
  });

  it('has follow-ups: some overdue, some ahead, one done', () => {
    expect(plan.tasks).toHaveLength(5);
    expect(plan.tasks.some((k) => k.dueAt < NOW && !k.done)).toBe(true);
    expect(plan.tasks.some((k) => k.dueAt > NOW)).toBe(true);
    expect(plan.tasks.filter((k) => k.done)).toHaveLength(1);
  });

  it('the SQL is plain ASCII, starts with a comment, and clears an earlier run before adding', () => {
    const sql = falconDemoSql(NOW);
    expect(sql.startsWith('-- ')).toBe(true);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: checking for bytes outside ASCII
    expect(/[^\x00-\x7f]/.test(sql)).toBe(false);
    expect(sql.indexOf('delete from leads')).toBeGreaterThan(-1);
    expect(sql.indexOf('delete from leads')).toBeLessThan(sql.indexOf('insert into leads'));
    expect(sql).toContain("'Asia/Dubai'");
  });
});
