import { describe, expect, it } from 'vitest';
import type { BusinessHoursDay } from '../../contracts/projects.ts';
import {
  badDay,
  copyToWeekdays,
  dayName,
  hoursChanged,
  hoursOf,
  hoursRequest,
  patchDay,
  timeParts,
  timeValue,
} from './hours.ts';

const week: BusinessHoursDay[] = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day < 6,
  from: '09:00',
  to: '18:00',
}));
const form = hoursOf({ timezone: 'Asia/Dubai', businessHours: [...week].reverse() });
const id = '00000000-0000-4000-8000-000000000001';

describe('business hours (M17 S4)', () => {
  it('lists the days from Monday and sees a change of one day or of the zone', () => {
    expect(form.days.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(hoursChanged(form, { ...form })).toBe(false);
    expect(hoursChanged(form, { ...form, days: patchDay(form.days, 3, { to: '17:00' }) })).toBe(
      true,
    );
    expect(hoursChanged(form, { ...form, timezone: 'Africa/Casablanca' })).toBe(true);
  });

  it('refuses a closing time that is not after the opening time, on an open day only', () => {
    const same = patchDay(form.days, 1, { to: '09:00' });
    expect(badDay(same[0] as BusinessHoursDay)).toBe(true);
    expect(hoursRequest(id, { ...form, days: same })).toBeNull();
    const closed = patchDay(same, 1, { open: false });
    expect(badDay(closed[0] as BusinessHoursDay)).toBe(false);
    expect(hoursRequest(id, { ...form, days: closed })).toEqual({
      projectId: id,
      timezone: 'Asia/Dubai',
      businessHours: closed,
    });
  });

  it('a saved zone this phone does not know does not block a change of the hours', () => {
    const days = patchDay(form.days, 1, { to: '17:00' });
    expect(hoursRequest(id, { timezone: 'America/Not_Known_Here', days })).toEqual({
      projectId: id,
      timezone: 'America/Not_Known_Here',
      businessHours: days,
    });
  });

  it('copies Monday to Tuesday until Friday and leaves the weekend', () => {
    const monday = patchDay(form.days, 1, { from: '08:30', to: '14:15' });
    const out = copyToWeekdays(monday);
    for (const d of out.slice(0, 5)) expect([d.from, d.to]).toEqual(['08:30', '14:15']);
    expect(out.slice(5)).toEqual(monday.slice(5));
  });

  it('reads and writes a time with two digits, and names the days', () => {
    expect(timeParts('07:05')).toEqual({ hour: 7, minute: 5 });
    expect(timeValue(7, 5)).toBe('07:05');
    expect([dayName(1), dayName(7)]).toEqual(['Monday', 'Sunday']);
  });
});
