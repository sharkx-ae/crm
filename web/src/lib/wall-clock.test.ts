import { expect, it } from 'vitest';
import { wallClock } from './wall-clock.ts';

it("reads the project's clock, over midnight and through daylight saving", () => {
  expect(wallClock('2026-12-01T05:30:00.000Z', 'Asia/Dubai')).toBe('2026-12-01T09:30');
  expect(wallClock('2026-12-31T20:00:00.000Z', 'Asia/Dubai')).toBe('2027-01-01T00:00');
  expect(wallClock('2026-07-01T08:00:00.000Z', 'Europe/Paris')).toBe('2026-07-01T10:00');
  expect(wallClock('2026-12-01T08:00:00.000Z', 'Europe/Paris')).toBe('2026-12-01T09:00');
});
