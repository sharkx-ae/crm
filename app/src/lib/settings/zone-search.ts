import { updateProjectSettingsRequest } from '../../contracts/projects.ts';
import { IANA_ZONES } from './zones.ts';

/** The zones the clients use (Dubai, Abu Dhabi, Morocco), first in the list as on the web. */
const COMMON = ['Asia/Dubai', 'Africa/Casablanca'];
/**
 * Today's names of places the server lists under an old one. The person looks for "Kolkata"; what is offered and sent stays
 * the name the api accepts.
 */
export const ALSO: Readonly<Record<string, string>> = {
  'Africa/Asmera': 'Asmara',
  'America/Coral_Harbour': 'Atikokan',
  'America/Godthab': 'Nuuk',
  'Asia/Calcutta': 'Kolkata',
  'Asia/Katmandu': 'Kathmandu',
  'Asia/Rangoon': 'Yangon',
  'Asia/Saigon': 'Ho Chi Minh',
  'Atlantic/Faeroe': 'Faroe',
  'Europe/Kiev': 'Kyiv',
  'Pacific/Enderbury': 'Kanton',
  'Pacific/Ponape': 'Pohnpei',
  'Pacific/Truk': 'Chuuk',
};
/** How many rows the sheet draws at once; the search narrows the rest. */
export const ZONE_LIMIT = 40;

/** The api's own check, run by this phone's engine: a name it cannot format would break every time shown. */
export const zoneAccepted = (zone: string): boolean =>
  updateProjectSettingsRequest.shape.timezone.safeParse(zone).success;

const plain = (s: string) => s.toLowerCase().replaceAll('_', ' ').trim();

/** The names to show for a search: the current one and the clients' own first, then the rest, at most `ZONE_LIMIT`. */
export function findZones(
  query: string,
  current: string,
  accepts: (zone: string) => boolean = zoneAccepted,
  zones: readonly string[] = IANA_ZONES,
): { zones: string[]; more: boolean } {
  const q = plain(query);
  const found: string[] = [];
  for (const zone of new Set([current, ...COMMON, ...zones])) {
    if (!plain(`${zone} ${ALSO[zone] ?? ''}`).includes(q) || !accepts(zone)) continue;
    if (found.length === ZONE_LIMIT) return { zones: found, more: true };
    found.push(zone);
  }
  return { zones: found, more: false };
}
