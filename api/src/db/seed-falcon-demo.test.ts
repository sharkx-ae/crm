import { describe, expect, it } from 'vitest';
import { buildFalconDemo } from './seed-falcon-demo.ts';

const NOW = new Date('2026-12-02T09:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

describe('Falcon demo data', () => {
  const plan = buildFalconDemo(NOW);

  it('is the same every time for the same moment', () => {
    expect(buildFalconDemo(NOW)).toEqual(plan);
  });

  it('spreads leads over the last 15 days, none in the future', () => {
    expect(plan.leads).toHaveLength(60);
    for (const l of plan.leads) {
      expect(l.createdAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect(l.createdAt.getTime()).toBeGreaterThan(NOW.getTime() - 15 * DAY);
    }
    const days = new Set(plan.leads.map((l) => l.createdAt.toISOString().slice(0, 10)));
    expect(days.size).toBeGreaterThanOrEqual(13);
  });

  it('has valid, unique Dubai mobiles and unique names', () => {
    const phones = plan.leads.map((l) => l.phoneE164);
    expect(new Set(phones).size).toBe(phones.length);
    for (const p of phones) expect(p).toMatch(/^\+971(50|52|54|55|56|58)555\d{4}$/);
    expect(new Set(plan.leads.map((l) => l.name)).size).toBe(60);
  });

  it('covers every status, and only a not-qualified lead has a reason', () => {
    for (const s of ['new', 'mql', 'sql', 'not_qualified']) {
      expect(plan.leads.some((l) => l.status === s)).toBe(true);
    }
    for (const l of plan.leads) expect(l.reason !== null).toBe(l.status === 'not_qualified');
  });

  it('has WhatsApp chats in order and never in the future; the newest chats wait for a reply', () => {
    const chatty = plan.leads.filter((l) => l.chat.length > 0);
    expect(chatty.length).toBeGreaterThanOrEqual(30);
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
});
