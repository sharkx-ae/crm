import { type BusinessHoursDay, updateProjectSettingsRequest } from '../../contracts/projects.ts';

export type Hours = { timezone: string; days: BusinessHoursDay[] };

export const hoursOf = (p: { timezone: string; businessHours: BusinessHoursDay[] }): Hours => ({
  timezone: p.timezone,
  days: [...p.businessHours].sort((a, b) => a.day - b.day),
});

export const hoursChanged = (a: Hours, b: Hours): boolean =>
  a.timezone !== b.timezone || JSON.stringify(a.days) !== JSON.stringify(b.days);

export const patchDay = (
  days: BusinessHoursDay[],
  day: number,
  change: Partial<BusinessHoursDay>,
): BusinessHoursDay[] => days.map((d) => (d.day === day ? { ...d, ...change } : d));

/** An open day whose closing time is not after its opening time. */
export const badDay = (d: BusinessHoursDay): boolean => d.open && d.to <= d.from;

/** Monday's hours go to Tuesday to Friday, as on the web. */
export function copyToWeekdays(days: BusinessHoursDay[]): BusinessHoursDay[] {
  const monday = days.find((d) => d.day === 1);
  if (!monday) return days;
  const { open, from, to } = monday;
  return days.map((d) => (d.day >= 2 && d.day <= 5 ? { ...d, open, from, to } : d));
}

/**
 * What the api is sent, or null when a day is wrong (shown on that day). The zone is not judged here: the list offers only
 * good ones, and one saved earlier that this phone's engine does not know must not block Save without a word.
 */
export function hoursRequest(projectId: string, form: Hours) {
  if (!updateProjectSettingsRequest.shape.businessHours.safeParse(form.days).success) return null;
  return { projectId, timezone: form.timezone, businessHours: form.days };
}

export const timeParts = (value: string): { hour: number; minute: number } => ({
  hour: Number(value.slice(0, 2)),
  minute: Number(value.slice(3, 5)),
});

const two = (n: number) => String(n).padStart(2, '0');
export const timeValue = (hour: number, minute: number): string => `${two(hour)}:${two(minute)}`;
export const twoDigits = two;

// 2024-01-01 was a Monday: ISO day n is that date plus n-1 days.
export const dayName = (day: number): string =>
  new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, day)),
  );
