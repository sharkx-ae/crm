// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import leads from '../../../messages/en/leads.json';
import type { LeadDetail, StaffLeadRow } from '../../contracts/leads.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { DeleteLeadModal } from './delete-lead-modal.tsx';
import { LeadActionsMenu } from './lead-actions-menu.tsx';
import { LeadDrawer } from './lead-drawer.tsx';
import { LeadEditForm } from './lead-edit-form.tsx';
import { LeadsTable } from './leads-table.tsx';

const refresh = vi.fn();
const push = vi.fn();
vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
  useRouter: () => ({ push, replace: vi.fn(), refresh }),
  usePathname: () => '/p/x/leads',
}));
const updateLead = vi.fn();
const deleteLead = vi.fn();
vi.mock('./lead-notes.tsx', () => ({ LeadNotes: () => null }));
vi.mock('../tasks/lead-tasks.tsx', () => ({ LeadTasks: () => null }));
vi.mock('../../lib/actions/leads.ts', () => ({
  updateLead: (...a: unknown[]) => updateLead(...a),
  deleteLead: (...a: unknown[]) => deleteLead(...a),
  markLead: vi.fn(),
  leadReasons: vi.fn(),
}));

const P = '11111111-1111-4111-8111-111111111111';
const AGO = new Date(Date.now() - 5 * 60_000).toISOString();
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
  createdAt: AGO,
  answers: {},
  ownerId: null,
  ownerName: null,
  services: null,
  product: null,
  appointmentAt: null,
};

const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const render = (ui: React.ReactElement) =>
  renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>{ui}</ProjectProvider>
    </ToastProvider>,
    { extra: { leads, errors } },
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the kebab in the table', () => {
  const table = (rowActions?: Parameters<typeof LeadsTable>[0]['rowActions']) =>
    render(
      <LeadsTable
        rows={[lead]}
        showOwner
        hrefFor={(id) => `?lead=${id}`}
        rowActions={rowActions}
      />,
    );

  it('staff rows have Edit and Delete behind a named trigger; a client table has none', async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    table({ onEdit, onDelete });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Omar Haddad' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Edit', 'Delete']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledWith(lead);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('choosing Delete asks the screen, and neither click opens the lead', async () => {
    const onDelete = vi.fn();
    table({ onEdit: vi.fn(), onDelete });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Omar Haddad' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith(lead);
    expect(push).not.toHaveBeenCalled();
  });

  it('without rowActions there is no kebab and no extra column', () => {
    table(undefined);
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull();
    expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  });

  it('the header names the column for screen readers', () => {
    table({ onEdit: vi.fn(), onDelete: vi.fn() });
    expect(screen.getAllByRole('columnheader').at(-1)?.textContent).toBe('Actions');
  });
});

describe('the pencil beside the name in the drawer (R18 S4)', () => {
  const onClose = vi.fn();
  const detail: LeadDetail = {
    view: 'staff',
    lead,
    qualification: { mqlDefinition: '', sqlDefinition: '', reasons: [] },
    whatsappState: 'none',
    owners: [],
    tasks: [],
    assignees: [],
    timeline: [],
  };
  const staff = () =>
    render(
      <LeadDrawer detail={detail} projectId={P} onEditingChange={vi.fn()} onClose={onClose} />,
    );
  const open = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit name of Omar Haddad' }));
    return screen.getByRole<HTMLInputElement>('textbox', { name: 'Lead name' });
  };
  const box = () => screen.queryByRole('textbox', { name: 'Lead name' });

  it('changes only the name, in place, with Enter', async () => {
    updateLead.mockResolvedValue({
      ok: true,
      data: { lead: { ...lead, name: 'Omar H.' }, changed: true },
    });
    staff();
    const input = await open();
    expect(input.value).toBe('Omar Haddad');
    expect(document.activeElement).toBe(input);
    await userEvent.clear(input);
    await userEvent.type(input, ' Omar H. {Enter}');
    expect(updateLead).toHaveBeenCalledWith({ projectId: P, leadId: lead.id, name: 'Omar H.' });
    await waitFor(() => expect(box()).toBeNull());
    expect(refresh).toHaveBeenCalled();
  });

  it('Esc and Cancel leave the name; an empty or unchanged one is not sent', async () => {
    staff();
    await userEvent.type(await open(), 'x{Escape}');
    expect(box()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Edit name of Omar Haddad');
    const input = await open();
    expect(input.value).toBe('Omar Haddad');
    await userEvent.clear(input);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save name' }).disabled).toBe(
      true,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.type(await open(), '{Enter}');
    expect(box()).toBeNull();
    expect(updateLead).not.toHaveBeenCalled();
  });

  it('a failed save keeps the box open with what was typed', async () => {
    updateLead.mockResolvedValue({ ok: false, error: { code: 'INTERNAL' } });
    staff();
    await userEvent.type(await open(), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(updateLead).toHaveBeenCalled());
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Lead name' }).value).toBe(
      'Omar Haddad!',
    );
  });

  it('without the right to edit there is no pencil', () => {
    render(<LeadDrawer detail={detail} projectId={P} onClose={onClose} />);
    expect(screen.queryByRole('button', { name: /Edit name/ })).toBeNull();
  });
});

describe('LeadActionsMenu', () => {
  it('Delete is the second item and carries the danger colour', async () => {
    render(<LeadActionsMenu name="Omar" onEdit={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Omar' }));
    expect(screen.getByRole('menuitem', { name: 'Delete' }).className).toContain(
      'text-role-danger',
    );
  });
});

describe('DeleteLeadModal', () => {
  const open = (extra: { onClose?: () => void; onDeleted?: (id: string) => void } = {}) =>
    render(
      <DeleteLeadModal
        target={{ id: lead.id, label: 'Omar Haddad' }}
        projectId={P}
        onClose={extra.onClose ?? vi.fn()}
        onDeleted={extra.onDeleted ?? vi.fn()}
      />,
    );

  it('says what goes and what stays, and nothing is deleted until the person confirms', async () => {
    open();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Omar Haddad and its notes, tasks and history/)).toBeTruthy();
    expect(within(dialog).getByText(/not recalled/)).toBeTruthy();
    expect(within(dialog).getByText(/WhatsApp chat stay/)).toBeTruthy();
    expect(deleteLead).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('aria-label')).not.toBe('Delete lead');
  });

  it('Delete lead calls the action, then tells the screen', async () => {
    deleteLead.mockResolvedValue({ ok: true, data: { ok: true } });
    const onDeleted = vi.fn();
    open({ onDeleted });
    await userEvent.click(screen.getByRole('button', { name: 'Delete lead' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(lead.id));
    expect(deleteLead).toHaveBeenCalledWith({ projectId: P, leadId: lead.id });
  });

  it('a lead that is already gone counts as deleted', async () => {
    deleteLead.mockResolvedValue({ ok: false, error: { code: 'NOT_FOUND' } });
    const onDeleted = vi.fn();
    open({ onDeleted });
    await userEvent.click(screen.getByRole('button', { name: 'Delete lead' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(lead.id));
  });

  it('another failure keeps the dialog open and the lead on screen', async () => {
    deleteLead.mockResolvedValue({ ok: false, error: { code: 'INTERNAL' } });
    const onDeleted = vi.fn();
    open({ onDeleted });
    await userEvent.click(screen.getByRole('button', { name: 'Delete lead' }));
    await waitFor(() => expect(deleteLead).toHaveBeenCalled());
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Cancel closes without deleting', async () => {
    const onClose = vi.fn();
    open({ onClose });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(deleteLead).not.toHaveBeenCalled();
  });
});

describe('LeadEditForm', () => {
  const setup = () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    const onDirtyChange = vi.fn();
    render(
      <LeadEditForm
        lead={lead}
        projectId={P}
        onDone={onDone}
        onCancel={onCancel}
        onDirtyChange={onDirtyChange}
      />,
    );
    return { onDone, onCancel, onDirtyChange };
  };

  it('starts with the stored values and Save is off until something changes', () => {
    setup();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Omar Haddad');
    expect((screen.getByLabelText('Phone') as HTMLInputElement).value).toBe('+971504127781');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/also change on the contact's other leads/)).toBeTruthy();
  });

  it('sends only the changed fields; an emptied field is sent as null; reports dirty', async () => {
    updateLead.mockResolvedValue({
      ok: true,
      data: { lead: { ...lead, name: 'Omar H.', campaign: null }, changed: true },
    });
    const { onDone, onDirtyChange } = setup();
    const name = screen.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Omar H.');
    await userEvent.clear(screen.getByLabelText('Campaign'));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(updateLead).toHaveBeenCalledWith({
      projectId: P,
      leadId: lead.id,
      name: 'Omar H.',
      campaign: null,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('services, product and appointment start blank; the time is sent as the project clock shows it (R18)', async () => {
    updateLead.mockResolvedValue({ ok: true, data: { lead, changed: true } });
    setup();
    const appointment = screen.getByLabelText('Appointment time') as HTMLInputElement;
    expect((screen.getByLabelText('Services') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Product') as HTMLInputElement).value).toBe('');
    expect(appointment.value).toBe('');
    await userEvent.type(screen.getByLabelText('Services'), 'Cleaning');
    fireEvent.change(appointment, { target: { value: '2026-12-30T09:30' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateLead).toHaveBeenCalledWith({
        projectId: P,
        leadId: lead.id,
        services: 'Cleaning',
        appointment: '2026-12-30T09:30',
      }),
    );
  });

  it('a date without a time is refused, not saved as "no appointment"', async () => {
    setup();
    const appointment = screen.getByLabelText('Appointment time');
    Object.defineProperty(appointment, 'validity', { value: { badInput: true } });
    await userEvent.type(screen.getByLabelText('Product'), 'Gold');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Pick both a date and a time.')).toBeTruthy();
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("shows the api's field errors under the field and keeps the form open", async () => {
    updateLead.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', details: { issues: [{ path: 'phone', code: 'phone_taken' }] } },
    });
    const { onDone } = setup();
    const phone = screen.getByLabelText('Phone');
    await userEvent.clear(phone);
    await userEvent.type(phone, '+971501110001');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Another contact already has this number.')).toBeTruthy();
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('says so when the api found nothing to change', async () => {
    updateLead.mockResolvedValueOnce({ ok: true, data: { lead, changed: false } });
    const { onDone } = setup();
    await userEvent.type(screen.getByLabelText('Campaign'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Nothing changed.')).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });

  it('shows contact_needs_key under the phone field', async () => {
    updateLead.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'VALIDATION',
        details: { issues: [{ path: 'phone', code: 'contact_needs_key' }] },
      },
    });
    setup();
    await userEvent.clear(screen.getByLabelText('Phone'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Keep a phone number or an email so this contact can be reached.'),
    ).toBeTruthy();
  });

  it("typing again clears that field's error; Cancel asks the drawer to leave", async () => {
    updateLead.mockResolvedValue({
      ok: false,
      error: {
        code: 'VALIDATION',
        details: { issues: [{ path: 'email', code: 'email_invalid' }] },
      },
    });
    const { onCancel } = setup();
    const email = screen.getByLabelText('Email');
    await userEvent.type(email, 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    await userEvent.type(email, 'y');
    expect(screen.queryByText('Enter a valid email address.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
