import type { ContactProfile, ContactRow, ContactSort } from '../../contracts/contacts.ts';
import { t } from '../i18n/index.ts';

// What the Contacts screens show, worked out without a screen (M15), so the rules are tested.

/** The three orders the phone offers, each in the direction a person expects. */
export const CONTACT_SORTS = ['activity', 'contact', 'leads'] as const satisfies ContactSort[];
export type PhoneContactSort = (typeof CONTACT_SORTS)[number];
export const SORT_DIR = { activity: 'desc', contact: 'asc', leads: 'desc' } as const;

type Named = { name: string | null; phoneDisplay: string | null };

/** The name, else the phone, else "Unnamed contact", as on the web. */
export const contactName = (who: Named): string =>
  who.name ?? who.phoneDisplay ?? t('contacts.unnamed');

/** A company is shown by its domain. */
export const rowTitle = (row: ContactRow): string => row.company?.domain ?? contactName(row);

export const peopleText = (n: number) =>
  t(n === 1 ? 'contacts.personOne' : 'contacts.personMany', { n });
export const leadsText = (n: number) =>
  t(n === 1 ? 'contacts.leadOne' : 'contacts.leadMany', { n });

/** The most the api takes (`contactsQuery`); the web cuts it at the same length. */
const SEARCH_MAX = 120;
/** The words to search for. Cut before an emoji, never through the middle of one: half of it cannot be sent. */
export const contactWords = (typed: string): string =>
  typed
    .trim()
    .slice(0, SEARCH_MAX)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim();

/**
 * A company is listed under the person active last, so the same one can come with another id on a later page: it is shown
 * once, where it came first.
 */
export function oneCardEach(rows: readonly ContactRow[]): ContactRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const domain = row.company?.domain;
    if (!domain) return true;
    if (seen.has(domain)) return false;
    seen.add(domain);
    return true;
  });
}

/** A name inside an English sentence, set apart (Unicode isolate), so an Arabic one does not turn the sentence round. */
export const isolated = (name: string): string => `\u2068${name}\u2069`;

type ProfileLead = ContactProfile['leads'][number];
export type ProfilePerson = {
  id: string;
  name: string | null;
  phone: string | null;
  phoneDisplay: string | null;
  email: string | null;
  leads: ProfileLead[];
  /** Older leads the api left out of the answer. */
  older: number;
};

/** The people of a profile, each with their own leads: everyone of a company, or the one person. */
export function peopleOf(profile: ContactProfile): ProfilePerson[] {
  const leadsOf = (id: string) => profile.leads.filter((l) => l.contactId === id);
  if (!profile.company) {
    const c = profile.contact;
    return [
      {
        id: c.id,
        name: c.name,
        phone: c.phone,
        phoneDisplay: c.phoneDisplay,
        email: c.email,
        leads: leadsOf(c.id),
        older: 0,
      },
    ];
  }
  return profile.company.people.map((p) => {
    const leads = leadsOf(p.id);
    return {
      id: p.id,
      name: p.name,
      phone: p.phoneDisplay ? dialable(p.phoneDisplay) : null,
      phoneDisplay: p.phoneDisplay,
      email: p.email,
      leads,
      older: Math.max(0, p.leadCount - leads.length),
    };
  });
}

/** A company's people carry only the phone as it is written; the phone app wants the digits and the plus. */
export const dialable = (shown: string): string => shown.replace(/[^\d+]/g, '');

/**
 * After deleting one person, whose profile to show: null = nobody is left, go back to the list. The profile is opened by
 * one person's id, so when that person is the one deleted, a colleague's id takes its place.
 */
export function profileAfterDelete(
  people: readonly { id: string }[],
  openId: string,
  deletedId: string,
): string | null {
  const left = people.filter((p) => p.id !== deletedId);
  if (left.length === 0) return null;
  return left.some((p) => p.id === openId) ? openId : (left[0]?.id ?? null);
}
