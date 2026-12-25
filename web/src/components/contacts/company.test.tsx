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
vi.mock('../../lib/actions/leads.ts', () => ({ deleteContact: vi.fn() }));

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
      { id: OMAR, name: 'Omar', phoneDisplay: null, email: 'omar@abc.com', leadCount: 1 },
    ],
  },
  leads: [],
  chats: [],
  notes: [],
  statusChanges: [],
};

describe('a company in Contacts', () => {
  it('the row shows the domain and how many people; one person shows as before', () => {
    show(
      <ContactsTable
        rows={[row, { ...row, id: OMAR, name: 'Omar', company: null }]}
        hrefFor={(id) => `?contact=${id}`}
        sort={{ sort: '', dir: 'asc' }}
        onSort={vi.fn()}
      />,
    );
    expect(screen.getByRole('link', { name: 'Open abc.com' }).textContent).toBe('abc.com2 people');
    expect(screen.getByRole('link', { name: 'Open Omar' }).textContent).toBe('Omar');
  });

  it('the profile lists the people and deletes one person, never the whole company', async () => {
    vi.mocked(deleteContact).mockResolvedValue({ ok: true, data: { ok: true } });
    show(<ContactDrawer profile={profile} projectId={P} onClose={vi.fn()} onDeleted={vi.fn()} />);
    const people = screen.getByRole('heading', { name: 'People (2)' }).closest('section');
    expect(within(people as HTMLElement).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Delete contact' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Omar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete contact' }));
    expect(deleteContact).toHaveBeenCalledWith({ projectId: P, contactId: OMAR });
  });

  it('a person on their own keeps the details and the delete button', () => {
    show(
      <ContactDrawer
        profile={{ ...profile, company: null }}
        projectId={P}
        onClose={vi.fn()}
        onDeleted={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Details' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete contact' })).toBeTruthy();
  });
});
