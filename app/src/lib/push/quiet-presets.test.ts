import { describe, expect, it } from 'vitest';
import { pushPrefs } from '../../contracts/push.ts';
import { presetKeys, presetOf, QUIET_PRESETS, withPreset } from './quiet-presets.ts';

const base = { muted: false, quietStart: null, quietEnd: null, timezone: 'Asia/Dubai' };

describe('quiet presets', () => {
  it('every preset produces preferences the api accepts', () => {
    for (const k of presetKeys)
      expect(pushPrefs.safeParse(withPreset(base, k)).success, k).toBe(true);
  });

  it('a preset round-trips, and "off" clears both ends', () => {
    for (const k of presetKeys) expect(presetOf(withPreset(base, k)), k).toBe(k);
    expect(withPreset({ ...base, quietStart: '22:00', quietEnd: '07:00' }, 'off')).toMatchObject({
      quietStart: null,
      quietEnd: null,
    });
  });

  it('a window set elsewhere that matches no preset shows as off, and the zone is kept', () => {
    expect(presetOf({ quietStart: '13:00', quietEnd: '14:00' })).toBe('off');
    expect(withPreset(base, 'night').timezone).toBe('Asia/Dubai');
    expect(QUIET_PRESETS.night).toEqual({ start: '22:00', end: '07:00' });
  });
});
