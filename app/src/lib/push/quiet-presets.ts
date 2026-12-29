import type { PushPrefs } from '../../contracts/push.ts';

// Quiet hours are chosen from a few windows, not a time picker (a native picker is a dependency, and three windows are
// what people use). The window is wall-clock in the phone's own time zone, sent with it.
export type QuietPreset = 'off' | 'night' | 'early' | 'late';

export const QUIET_PRESETS: Record<QuietPreset, { start: string; end: string } | null> = {
  off: null,
  night: { start: '22:00', end: '07:00' },
  early: { start: '21:00', end: '08:00' },
  late: { start: '23:00', end: '06:00' },
};

export const presetKeys = Object.keys(QUIET_PRESETS) as QuietPreset[];

/** Which preset a saved window is; a window set elsewhere that matches none reads as "off" so the person can pick one. */
export function presetOf(p: Pick<PushPrefs, 'quietStart' | 'quietEnd'>): QuietPreset {
  for (const k of presetKeys) {
    const w = QUIET_PRESETS[k];
    if (w && w.start === p.quietStart && w.end === p.quietEnd) return k;
  }
  return 'off';
}

export function withPreset(p: PushPrefs, preset: QuietPreset): PushPrefs {
  const w = QUIET_PRESETS[preset];
  return { ...p, quietStart: w?.start ?? null, quietEnd: w?.end ?? null };
}

/** The zone to send with the preferences: the phone's, or UTC when the engine cannot say. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
