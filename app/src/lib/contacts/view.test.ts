import { describe, expect, it } from 'vitest';
import {
  type ContactProfile,
  contactProfile,
  contactRow,
  contactsQuery,
} from '../../contracts/contacts.ts';
import {
  contactName,
  contactWords,
  dialable,
  isolated,
  leadsText,
  oneCardEach,
  peopleOf,
  profileAfterDelete,
  rowTitle,
} from './view.ts';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const AT = '2026-12-01T10:00:00.000Z';
const lead = (n: number, contactId: string) => ({
  id: id(n),
  contactId,
  name: null,
  phone: null,
  phoneDisplay: null,
  email: null,
  source: 'meta',
  campaign: null,
  status: 'new',
  reason: null,
  createdAt: AT,
  answers: {},
  ownerId: null,
  ownerName: null,
});
const profile = (over: Record<string, unknown> = {}): ContactProfile =>
  contactProfile.parse({
    contact: {
      id: id(1),
      name: 'Layla',
      phone: '+971500000001',
      phoneDisplay: '+971 50 000 0001',
      email: null,
      createdAt: AT,
    },
    company: null,
    leads: [lead(5, id(1)), lead(6, id(1))],
    chats: [],
    notes: [],
    statusChanges: [],
    ...over,
  });
const person = (n: number, leadCount: number) => ({
  id: id(n),
  name: null,
  phoneDisplay: n === 1 ? '+971 50 000 0001' : null,
  email: null,
  leadCount,
});

describe('names', () => {
  it('falls back from the name to the phone to Unnamed contact', () => {
    expect(contactName({ name: 'Layla', phoneDisplay: '+971 50' })).toBe('Layla');
    expect(contactName({ name: null, phoneDisplay: '+971 50' })).toBe('+971 50');
    expect(contactName({ name: null, phoneDisplay: null })).toBe('Unnamed contact');
  });

  it('a company is shown by its domain', () => {
    const row = contactRow.parse({
      ...{ id: id(1), name: 'Nora', phone: null, phoneDisplay: null, email: null, leadCount: 3 },
      ...{
        latestStatus: 'new',
        lastActivityAt: AT,
        company: { domain: 'northwind.example', people: 4 },
      },
    });
    expect(rowTitle(row)).toBe('northwind.example');
    expect(rowTitle({ ...row, company: null })).toBe('Nora');
  });

  it('one lead, two leads', () => {
    expect([leadsText(0), leadsText(1), leadsText(2)]).toEqual(['0 leads', '1 lead', '2 leads']);
  });
});

describe('peopleOf', () => {
  it('a person: themselves with all their leads', () => {
    const people = peopleOf(profile());
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ id: id(1), phone: '+971500000001', older: 0 });
    expect(people[0]?.leads.map((l) => l.id)).toEqual([id(5), id(6)]);
  });

  it('a company: each person with their own leads, and how many older ones were left out', () => {
    const people = peopleOf(
      profile({
        company: {
          domain: 'northwind.example',
          people: [person(1, 4), person(2, 1), person(3, 0)],
        },
        leads: [lead(5, id(1)), lead(6, id(2))],
      }),
    );
    expect(people.map((p) => [p.leads.length, p.older])).toEqual([
      [1, 3],
      [1, 0],
      [0, 0],
    ]);
    expect(people.map((p) => p.phone)).toEqual(['+971500000001', null, null]);
  });

  it('a phone as written becomes one that can be dialled', () => {
    expect(dialable('+33 6 00-00 (00) 03')).toBe('+33600000003');
  });
});

describe('after deleting one person', () => {
  const people = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('the last person: back to the list', () => {
    expect(profileAfterDelete([{ id: 'a' }], 'a', 'a')).toBeNull();
  });
  it('a colleague: the same profile; the person it was opened by: a colleague takes over', () => {
    expect(profileAfterDelete(people, 'a', 'b')).toBe('a');
    expect(profileAfterDelete(people, 'a', 'a')).toBe('b');
  });
});

describe('the list', () => {
  it('searches for at most the 120 characters the api takes, and never for half an emoji', () => {
    expect(contactWords('  +971 50 ')).toBe('+971 50');
    expect(contactWords('ليلى حداد ')).toBe('ليلى حداد');
    for (const typed of ['a'.repeat(300), `${'a'.repeat(119)}😀`, `${'a'.repeat(119)} b`]) {
      const words = contactWords(typed);
      expect(contactsQuery.safeParse({ projectId: id(1), q: words }).success).toBe(true);
      expect(() => encodeURIComponent(words)).not.toThrow();
      expect(contactWords(words)).toBe(words); // the box is set to it: it must not ask again for ever
    }
  });

  it('shows a company once, also when it comes again under another person', () => {
    const row = (n: number, domain: string | null) =>
      contactRow.parse({
        ...{ id: id(n), name: null, phone: null, phoneDisplay: null, email: null, leadCount: 1 },
        ...{ latestStatus: 'new', lastActivityAt: AT },
        company: domain ? { domain, people: 2 } : null,
      });
    const rows = [row(1, 'a.example'), row(2, null), row(3, 'a.example'), row(4, null)];
    expect(oneCardEach(rows).map((r) => r.id)).toEqual([id(1), id(2), id(4)]);
  });
});

it('a right-to-left name is set apart from the English sentence it opens', () => {
  expect(isolated('ليلى')).toBe('\u2068ليلى\u2069');
});
