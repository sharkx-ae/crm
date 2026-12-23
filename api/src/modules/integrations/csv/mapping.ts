import type { CsvMapping } from '../../../contracts/csv.ts';
import type { MappingTarget } from '../../../contracts/leads.ts';
import { applyMapping, normalisePhone } from '../../leads/index.ts';

// A CSV row → the lead's fields. On top of the form mapping (name, phone, email, notes, custom):
// - First name + last name are joined into the name, unless a name column already has one.
// - Mobile, then phone, is the lead's one phone: the first valid number wins (if none is valid, the first one given, so
//   the row is skipped as before). Corporate phone is used only for a row with no email and no valid mobile or phone.
//   The other numbers stay as custom answers.
// - Title and company stay on the lead as custom answers, under their column header.

type Mapped = ReturnType<typeof applyMapping>;

const PHONE_RANK = { mobile: 0, phone: 1, corporatePhone: 2 } as const;

export function applyCsvMapping(
  answers: Record<string, string>,
  mapping: CsvMapping,
  city: string | null | undefined,
): Mapped {
  const rest: Record<string, string> = {};
  const restMapping: Record<string, MappingTarget> = {};
  let first: string | undefined;
  let last: string | undefined;
  const phones: { header: string; value: string; rank: number }[] = [];

  for (const [header, raw] of Object.entries(answers)) {
    const value = raw.trim();
    if (!value) continue;
    const target = mapping[header] ?? 'custom';
    switch (target) {
      case 'firstName':
        first ??= value;
        break;
      case 'lastName':
        last ??= value;
        break;
      case 'mobile':
      case 'phone':
      case 'corporatePhone':
        phones.push({ header, value, rank: PHONE_RANK[target] });
        break;
      case 'title':
      case 'company':
        rest[header] = value;
        restMapping[header] = 'custom';
        break;
      default:
        rest[header] = value;
        restMapping[header] = target;
    }
  }

  const mapped = applyMapping(rest, restMapping);
  const joined = [first, last].filter(Boolean).join(' ');
  if (!mapped.name && joined) mapped.name = joined;

  // Stable sort: same rank keeps column order.
  phones.sort((a, b) => a.rank - b.rank);
  const valid = (p: { value: string }) => normalisePhone(p.value, city)?.valid === true;
  // Contacts are matched on phone before email, and a corporate number is shared by everyone at the company: it
  // becomes the lead's phone only when nothing else can reach the person (no email, no valid mobile or phone).
  const personal = phones.filter((p) => p.rank < PHONE_RANK.corporatePhone);
  const pool = mapped.email || personal.some(valid) ? personal : phones;
  const chosen = pool.find(valid) ?? pool[0];
  if (chosen) mapped.phone = chosen.value;
  for (const p of phones) if (p !== chosen) mapped.custom[p.header] = p.value;
  return mapped;
}
