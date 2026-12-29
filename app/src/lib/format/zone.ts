import { zoneOffsetMs } from '../audit/days.ts';
import { t } from '../i18n/index.ts';
import { dayLabel, clockIn } from '../inbox/thread-days.ts';
import { ALSO } from '../settings/zone-search.ts';

// A client project's time zone in words, and a time in that zone (Settings, M24 S4).

/** "Dubai (GMT+4)": the place of the zone and its distance from GMT on that day. A zone the engine does not know stays its name. */
export function zoneWords(timeZone: string, at: Date = new Date()): string {
  let minutes: number;
  try {
    minutes = Math.round(zoneOffsetMs(timeZone, at.getTime()) / 60_000);
  } catch {
    return timeZone;
  }
  if (!Number.isFinite(minutes)) return timeZone;
  const city = ALSO[timeZone] ?? (timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' ');
  const away = Math.abs(minutes);
  const rest = away % 60;
  const offset =
    minutes === 0
      ? ''
      : `${minutes < 0 ? '-' : '+'}${Math.floor(away / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
  return t('projectSettings.app.zone', { city, offset });
}

/** "Today, 14:05", "Yesterday, 09:00" or "15 Jun, 09:00", in that zone. */
export function updatedWords(iso: string, timeZone: string, now: Date = new Date()): string {
  const day = dayLabel(
    iso,
    timeZone,
    { today: t('projectSettings.app.today'), yesterday: t('projectSettings.app.yesterday') },
    now,
  );
  return t('projectSettings.app.updatedAt', { day, time: clockIn(iso, timeZone) });
}
