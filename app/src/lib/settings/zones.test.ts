import { describe, expect, it, vi } from 'vitest';
import { updateProjectSettingsRequest } from '../../contracts/projects.ts';
import { findZones, ZONE_LIMIT } from './zone-search.ts';
import { IANA_ZONES } from './zones.ts';

describe('the time zones offered (M17 S4)', () => {
  it('are the names the server accepts, each one', () => {
    // the same Node as the server: this list is what the api's check is built from
    expect([...IANA_ZONES]).toEqual(Intl.supportedValuesOf('timeZone'));
    for (const zone of IANA_ZONES) {
      expect(updateProjectSettingsRequest.shape.timezone.safeParse(zone).success, zone).toBe(true);
    }
  });

  it('pass the check the phone runs, which has no list of its own', async () => {
    // as in Hermes: the contract is loaded again without Intl.supportedValuesOf
    const list = Intl.supportedValuesOf;
    vi.resetModules();
    try {
      Object.defineProperty(Intl, 'supportedValuesOf', { value: undefined, configurable: true });
      const { zoneAccepted: onPhone } = await import('./zone-search.ts');
      expect(onPhone('UTC')).toBe(true); // proof that it is the phone's branch: the server's list has no UTC
      for (const zone of IANA_ZONES) expect(onPhone(zone), zone).toBe(true);
      expect(onPhone('+04:00')).toBe(false);
      expect(onPhone('asia/dubai')).toBe(false);
    } finally {
      Object.defineProperty(Intl, 'supportedValuesOf', { value: list, configurable: true });
    }
  });

  it('start with the current one and the clients own, and search by words', () => {
    const all = findZones('', 'Europe/Paris');
    expect(all.zones.slice(0, 3)).toEqual(['Europe/Paris', 'Asia/Dubai', 'Africa/Casablanca']);
    expect(all.zones).toHaveLength(ZONE_LIMIT);
    expect(all.more).toBe(true);
    expect(findZones(' new york ', 'Asia/Dubai')).toEqual({
      zones: ['America/New_York'],
      more: false,
    });
    expect(findZones('nowhere', 'Asia/Dubai')).toEqual({ zones: [], more: false });
  });

  it('finds a place by its present name too, and offers the name the api takes', () => {
    const first = (q: string) => findZones(q, 'Asia/Dubai').zones;
    expect(first('kolkata')).toEqual(['Asia/Calcutta']);
    expect(first('Kyiv')).toEqual(['Europe/Kiev']);
    expect(first('ho chi minh')).toEqual(['Asia/Saigon']);
    expect(first('calcutta')).toEqual(['Asia/Calcutta']);
  });

  it('never offers a name the check refuses', () => {
    const accepts = (z: string) => z !== 'Asia/Dubai';
    expect(findZones('dubai', 'Asia/Dubai', accepts).zones).toEqual([]);
  });
});
