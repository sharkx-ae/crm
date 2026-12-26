// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import leads from '../../../messages/en/leads.json';
import tasks from '../../../messages/en/tasks.json';
import type { LeadDetail, StaffLeadRow } from '../../contracts/leads.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { LeadDrawer } from './lead-drawer.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, ...rest }: { href: string }) => <a href={href} {...rest} />,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/p/x/leads',
}));
vi.mock('../../lib/actions/leads.ts', () => ({
  updateLead: vi.fn(),
  deleteLead: vi.fn(),
  markLead: vi.fn(),
  assignLead: vi.fn(),
  leadReasons: vi.fn(),
  listLeadNotes: vi.fn(),
  addLeadNote: vi.fn(),
}));
vi.mock('./lead-notes.tsx', () => ({ LeadNotes: () => null }));
vi.mock('../tasks/lead-tasks.tsx', () => ({ LeadTasks: () => null }));
vi.mock('./owner-select.tsx', () => ({ OwnerSelect: () => null }));
vi.mock('./mark-control.tsx', () => ({ MarkControl: () => null }));

const P = '11111111-1111-4111-8111-111111111111';
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const lead: StaffLeadRow = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Omar Haddad',
  phone: '+971504127781',
  phoneDisplay: '+971 50 412 7781',
  email: 'omar@example.com',
  source: 'meta',
  campaign: 'Spring offer',
  status: 'new',
  reason: null,
  createdAt: new Date().toISOString(),
  answers: {},
  ownerId: null,
  ownerName: null,
  services: null,
  product: null,
  appointmentAt: null,
};
const qualification = { mqlDefinition: '', sqlDefinition: '', reasons: [] };
const staffDetail = {
  view: 'staff',
  lead,
  qualification,
  whatsappState: 'none',
  owners: [],
  tasks: [],
  assignees: [],
  timeline: [],
} as unknown as LeadDetail;
const clientDetail = {
  view: 'client',
  lead,
  qualification,
  owners: [],
  tasks: [],
  assignees: [],
} as unknown as LeadDetail;

const onClose = vi.fn();
const onEditingChange = vi.fn();
const onDelete = vi.fn();
const render = (props: Partial<Parameters<typeof LeadDrawer>[0]> = {}) =>
  renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>
        <LeadDrawer
          detail={staffDetail}
          projectId={P}
          onClose={onClose}
          onEditingChange={onEditingChange}
          onDelete={onDelete}
          {...props}
        />
      </ProjectProvider>
    </ToastProvider>,
    { extra: { leads, errors, tasks } },
  );

beforeEach(() => vi.clearAllMocks());

describe('the lead drawer, staff (L7)', () => {
  it('has an Edit button on the Contact section and a kebab in the header', async () => {
    render();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEditingChange).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Omar Haddad' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith({ id: lead.id, label: 'Omar Haddad' });
  });

  it('in edit mode shows the form instead of the phone, email and campaign rows', () => {
    render({ editing: true });
    expect(screen.getByLabelText('Phone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByText('Source')).toBeTruthy();
  });

  it('Cancel on an untouched form leaves edit mode without asking', async () => {
    render({ editing: true });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onEditingChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Discard changes?')).toBeNull();
  });

  it('Cancel after typing asks first; Keep editing stays, Discard leaves', async () => {
    render({ editing: true });
    await userEvent.type(screen.getByLabelText('Name'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    expect(onEditingChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onEditingChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onEditingChange).toHaveBeenCalledWith(false);
  });

  it('closing the drawer with unsaved edits asks before it closes', async () => {
    render({ editing: true });
    await userEvent.type(screen.getByLabelText('Name'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Esc after typing asks before it leaves the form', async () => {
    render({ editing: true });
    await userEvent.type(screen.getByLabelText('Name'), 'x');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    expect(onEditingChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Esc leaves the edit form first and does not close the drawer', async () => {
    render({ editing: true });
    await userEvent.keyboard('{Escape}');
    expect(onEditingChange).toHaveBeenCalledWith(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('the lead drawer, client', () => {
  it('has no Edit, no kebab and no form, even if edit is asked for', () => {
    render({
      detail: clientDetail,
      editing: true,
      onEditingChange: undefined,
      onDelete: undefined,
    });
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull();
    expect(screen.queryByLabelText('Phone')).toBeNull();
    expect(screen.getByText('+971 50 412 7781')).toBeTruthy();
  });

  it('shows the owner and the tasks, but not the notes or the timeline (R16)', () => {
    render({ detail: clientDetail, onEditingChange: undefined, onDelete: undefined });
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(['Qualification', 'Contact', 'Form answers', 'Owner', 'Tasks']);
  });
});
