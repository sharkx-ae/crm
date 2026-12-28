import { describe, expect, it } from 'vitest';
import { updateProjectSettingsRequest } from '../../contracts/projects.ts';
import { findZones, ZONE_LIMIT, zoneAccepted } from './zone-search.ts';
import { IANA_ZONES } from './zones.ts';

describe('the time zones offered (M17 S4)', () => {
  it('are the names the server accepts, each one', () => {
    // the same Node as the server: this list is what the api's check is built from
    expect([...IANA_ZONES]).toEqual(Intl.supportedValuesOf('timeZone'));
    for (const zone of IANA_ZONES) {
      expect(updateProjectSettingsRequest.shape.timezone.safeParse(zone).success, zone).toBe(true);
    }
  });

  it('pass the check the phone runs, which has no list of its own', () => {
    // as in Hermes: the contract is loaded again without Intl.supportedValuesOf
    const shape = /^(UTC|[A-Z][A-Za-z_]*(\/[A-Za-z0-9_+-]+)+)$/;
    for (const zone of IANA_ZONES) expect(shape.test(zone), zone).toBe(true);
    expect(zoneAccepted('+04:00')).toBe(false);
    expect(zoneAccepted('asia/dubai')).toBe(false);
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
