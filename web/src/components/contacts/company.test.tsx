// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import common from '../../../messages/en/common.json';
import contacts from '../../../messages/en/contacts.json';
import leads from '../../../messages/en/leads.json';
import type { ContactProfile, ContactRow } from '../../contracts/contacts.ts';
import { deleteContact } from '../../lib/actions/leads.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ContactDrawer } from './contact-drawer.tsx';
import { ContactsTable } from './contacts-table.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('../../lib/actions/leads.ts', () => ({ deleteContact: vi.fn(), updateLead: vi.fn() }));

// R16: how a company (people who share an email domain, B2B clients) looks in Contacts.
const P = '11111111-1111-4111-8111-111111111111';
const SARA = '22222222-2222-4222-8222-222222222222';
const OMAR = '33333333-3333-4333-8333-333333333333';
const NOW = new Date().toISOString();
const project = {
  id: P,
  name: 'Acme Trade',
  city: 'Dubai',
  industry: 'Trade',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const show = (ui: React.ReactElement) =>
  renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>{ui}</ProjectProvider>
    </ToastProvider>,
    { extra: { contacts, common, leads } },
  );

const row: ContactRow = {
  id: SARA,
  name: 'Sara',
  phone: null,
  phoneDisplay: null,
  email: 'sara@abc.com',
  leadCount: 3,
  latestStatus: 'new',
  lastActivityAt: NOW,
  company: { domain: 'abc.com', people: 2 },
};

const OMAR_LEAD = '44444444-4444-4444-8444-444444444443';
const lead = (contactId: string, n: number): ContactProfile['leads'][number] => ({
  id: `44444444-4444-4444-8444-44444444444${n}`,
  contactId,
  name: null,
  phone: null,
  phoneDisplay: null,
  email: null,
  source: 'website',
  campaign: null,
  status: 'new',
  reason: null,
  createdAt: NOW,
  answers: {},
  ownerId: null,
  ownerName: null,
  services: null,
  product: null,
  appointmentAt: null,
});

const profile: ContactProfile = {
  contact: {
    id: SARA,
    name: 'Sara',
    phone: null,
    phoneDisplay: null,
    email: 'sara@abc.com',
    createdAt: NOW,
  },
  company: {
    domain: 'abc.com',
    people: [
      { id: SARA, name: 'Sara', phoneDisplay: null, email: 'sara@abc.com', leadCount: 2 },
      {
        id: OMAR,
        name: 'Omar',
        phoneDisplay: '+971 50 111 1111',
        email: 'omar@abc.com',
        leadCount: 1,
      },
    ],
  },
  leads: [
    lead(SARA, 1),
    lead(SARA, 2),
    {
      ...lead(OMAR, 3),
      source: 'meta',
      services: 'Cleaning',
      appointmentAt: '2026-12-30T05:30:00.000Z',
    },
  ],
  chats: [],
  notes: [],
  statusChanges: [],
};

const drawer = (shown: ContactProfile = profile) => {
  const onClose = vi.fn();
  show(<ContactDrawer profile={shown} projectId={P} onClose={onClose} onDeleted={vi.fn()} />);
  return { onClose };
};

describe('a company in Contacts', () => {
  it('the row shows the domain and how many people; one person shows as before', () => {
    show(
      <ContactsTable
        rows={[row, { ...row, id: OMAR, name: 'Omar', company: null }]}
        hrefFor={(id) => `?contact=${id}`}
        sort={{ sort: '', dir: 'asc' }}
        onSort={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('link', { name: 'Open abc.com' }).textContent).toBe('abc.com2 people');
    expect(screen.getByRole('link', { name: 'Open Omar' }).textContent).toBe('Omar');
  });

  it('a person can be deleted from the list; a company cannot', async () => {
    const onDelete = vi.fn();
    show(
      <ContactsTable
        rows={[row, { ...row, id: OMAR, name: 'Omar', company: null }]}
        hrefFor={(id) => `?contact=${id}`}
        sort={{ sort: '', dir: 'asc' }}
        onSort={vi.fn()}
        onDelete={onDelete}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Delete abc.com' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Omar' }));
    expect(onDelete).toHaveBeenCalledWith({ id: OMAR, name: 'Omar' });
  });

  it('one card per person holds their phone, email and own leads, each a link with its source (R18)', () => {
    drawer();
    expect(screen.getByRole('heading', { name: 'People (2)' })).toBeTruthy();
    const sara = within(screen.getByRole('article', { name: 'Sara' }));
    expect(sara.getByText('sara@abc.com')).toBeTruthy();
    expect(sara.getAllByRole('link')).toHaveLength(2);
    const omar = within(screen.getByRole('article', { name: 'Omar' }));
    expect(omar.getByText('+971 50 111 1111')).toBeTruthy();
    const link = omar.getByRole('link');
    expect(link.getAttribute('href')).toBe(`/p/${P}/leads?lead=${OMAR_LEAD}`);
    expect(link.textContent).toContain('Meta');
    expect(link.querySelector('svg')).toBeTruthy();
    expect(link.textContent).toContain('Services: Cleaning');
    expect(link.textContent).toContain('30 Dec 2026, 09:30');
    expect(link.textContent).not.toContain('Product');
  });

  it('Edit sits beside the name for one lead and on each lead for several; the form opens in the card', async () => {
    drawer();
    const sara = within(screen.getByRole('article', { name: 'Sara' }));
    expect(sara.queryByRole('button', { name: 'Edit Sara' })).toBeNull();
    expect(sara.getAllByRole('button', { name: /^Edit the lead of Sara/ })).toHaveLength(2);
    const omar = within(screen.getByRole('article', { name: 'Omar' }));
    await userEvent.click(omar.getByRole('button', { name: 'Edit Omar' }));
    expect((omar.getByLabelText('Services') as HTMLInputElement).value).toBe('Cleaning');
    expect((omar.getByLabelText('Appointment time') as HTMLInputElement).value).toBe(
      '2026-12-30T09:30',
    );
    // One form at a time.
    for (const b of sara.getAllByRole<HTMLButtonElement>('button', { name: /^Edit the lead/ }))
      expect(b.disabled).toBe(true);
    await userEvent.click(omar.getByRole('button', { name: 'Cancel' }));
    expect(omar.queryByLabelText('Services')).toBeNull();
  });

  it('closing with typed text asks first', async () => {
    const { onClose } = drawer();
    const omar = within(screen.getByRole('article', { name: 'Omar' }));
    await userEvent.click(omar.getByRole('button', { name: 'Edit Omar' }));
    await userEvent.type(omar.getByLabelText('Product'), 'Gold');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('deletes one person, never the whole company', async () => {
    vi.mocked(deleteContact).mockResolvedValue({ ok: true, data: { ok: true } });
    drawer();
    expect(screen.queryByRole('button', { name: 'Delete abc.com' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Omar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete contact' }));
    expect(deleteContact).toHaveBeenCalledWith({ projectId: P, contactId: OMAR });
  });

  it('a person on their own gets the same card, with edit and delete', () => {
    drawer({ ...profile, company: null, leads: profile.leads.slice(0, 1) });
    expect(screen.getByRole('heading', { name: 'Leads (1)' })).toBeTruthy();
    const card = within(screen.getByRole('article', { name: 'Sara' }));
    expect(card.getByRole('button', { name: 'Edit Sara' })).toBeTruthy();
    expect(card.getByRole('button', { name: 'Delete Sara' })).toBeTruthy();
  });

  it('says when a person has more leads than the profile holds', () => {
    drawer({ ...profile, leads: profile.leads.slice(1) });
    expect(screen.getByText('1 older lead is in Leads.')).toBeTruthy();
  });
});
