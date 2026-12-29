import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// R-M15, R-M16: two fast taps, before the screen is drawn again, do a thing once, on every sheet and row that writes.
const phone = fakePhone();
const { leadStore } = await import('../data/lead-store.ts');
const { taskStore } = await import('../data/task-store.ts');
const { default: Note } = await import('../../app/lead-note.tsx');
const { default: Mark } = await import('../../app/lead-mark.tsx');
const { default: Assign } = await import('../../app/lead-assign.tsx');
const { default: Status } = await import('../../app/ticket-status.tsx');
const { default: Task } = await import('../../app/task/[id].tsx');
const { default: Tasks } = await import('../../app/(tabs)/tasks.tsx');
const { default: NewTicket } = await import('../../app/support/new.tsx');
const { default: Code } = await import('../../app/code.tsx');
const { default: SignOut } = await import('../../app/sign-out.tsx');
const { default: Forgot } = await import('../../app/forgot-password.tsx');
const { default: WhatsApp } = await import('../../app/whatsapp-connect.tsx');
const { LeadBar } = await import('../../components/inbox/lead-bar.tsx');
const { default: EditLead } = await import('../../app/lead-edit.tsx');
const { default: DeleteLead } = await import('../../app/lead-delete.tsx');
const { Composer } = await import('../../components/inbox/composer.tsx');

const LEAD = 'lead-1';
const task = (id: string) => ({
  id,
  title: `Call ${id}`,
  leadId: null,
  leadName: null,
  dueAt: null,
  doneAt: null,
  overdue: false,
  assigneeName: null,
});
const detail = {
  view: 'staff',
  lead: { id: LEAD, name: 'Layla', status: 'new', ownerId: null },
  qualification: { reasons: ['No budget'], mqlDefinition: '', sqlDefinition: '' },
  owners: [{ id: 'u1', name: 'Omar' }],
};
const chat = { conversationId: 'c1', lead: null };

/** A call that is answered only when the test is over: what the second tap finds. */
const slow = () => vi.fn(() => new Promise<never>(() => undefined));
beforeEach(() => {
  leadStore.clear();
  taskStore.clear();
  phone.me = person('manager');
  phone.session = null;
  phone.offline = false;
  phone.params = { id: LEAD, projectId: PROJECT };
  phone.calls = {};
  phone.api = { lead: async () => detail };
});

describe('two fast taps', () => {
  it('Add note writes one note (R-M15)', async () => {
    phone.api = { addNote: slow() };
    const s = phone.show(Note);
    s.type('Call back on Sunday');
    s.pressTwice(t('leads.note.save'));
    expect(phone.api.addNote).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Mark', Mark, 'markLead', t('leads.mark.mql'), t('leads.mark.save')],
    ['Assign', Assign, 'assignLead', 'Omar', t('leads.assign.save')],
  ])('%s', async (_n, Sheet, call, choice, button) => {
    phone.api[call] = slow();
    const s = phone.show(Sheet);
    await settle();
    s.press(choice);
    s.pressTwice(button);
    expect(phone.api[call]).toHaveBeenCalledTimes(1);
  });

  it('Ticket status: one request, and the same status closes the sheet once', async () => {
    phone.params = { id: 't1', projectId: PROJECT, current: 'open' };
    phone.api = { setTicketStatus: slow() };
    phone.show(Status).pressTwice(t('support.status.resolved'));
    expect(phone.api.setTicketStatus).toHaveBeenCalledTimes(1);
    phone.show(Status).pressTwice(t('support.status.open'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('Mark as done on the task', async () => {
    taskStore.load([task('a')] as never, 'UTC');
    phone.params = { id: 'a', projectId: PROJECT };
    phone.api = { completeTask: slow() };
    phone.show(Task).pressTwice(t('tasks.detail.markDone'));
    expect(phone.api.completeTask).toHaveBeenCalledTimes(1);
  });

  it('the done circle of a task: once for each task, and another task does not wait', async () => {
    phone.api = {
      tasks: async () => ({ tasks: [task('a'), task('b')], timezone: 'UTC' }),
      completeTask: slow(),
      inboxSummary: async () => ({ numbers: [] }),
    };
    const s = phone.show(Tasks);
    await settle();
    const [a, b] = ['a', 'b'].map((id) => t('tasks.markDoneRow', { title: `Call ${id}` }));
    s.pressTwice(a as string);
    s.press(b as string);
    expect(vi.mocked(phone.api.completeTask as () => void).mock.calls).toEqual([
      [PROJECT, 'a'],
      [PROJECT, 'b'],
    ]);
  });

  it('New ticket', async () => {
    phone.me = person('client');
    phone.api = { createTicket: slow() };
    const s = phone.show(NewTicket);
    s.type('Reports', t('support.form.subject'));
    s.type('The totals do not match', t('support.form.message'));
    s.pressTwice(t('support.form.send'));
    expect(phone.api.createTicket).toHaveBeenCalledTimes(1);
  });

  it('Mark a chat as a lead', async () => {
    phone.api = { markChatAsLead: slow() };
    const s = phone.show(LeadBar, { chat, projectId: PROJECT, onChanged: vi.fn() });
    s.pressTwice(t('inbox.thread.markAsLead'));
    expect(phone.api.markChatAsLead).toHaveBeenCalledTimes(1);
  });

  // M24 S8: the name pencil is gone; a lead is edited on its own screen and deleted from a sheet.
  it('Edit lead sends one save, and Delete lead one delete', async () => {
    phone.api = { lead: async () => detail, updateLead: slow(), deleteLead: slow() };
    const edit = phone.show(EditLead);
    await settle();
    edit.type('Layla Haddad', t('leads.edit.name'));
    edit.pressTwice(t('leads.edit.save'));
    expect(phone.api.updateLead).toHaveBeenCalledTimes(1);
    const sheet = phone.show(DeleteLead);
    await settle();
    sheet.pressTwice(t('leads.delete.confirm'));
    expect(phone.api.deleteLead).toHaveBeenCalledTimes(1);
  });

  it('Send a reply', async () => {
    phone.api = { sendMessage: slow() };
    const s = phone.show(Composer, {
      projectId: PROJECT,
      chat,
      name: 'Layla',
      block: null,
      onSent: vi.fn(),
    });
    s.type('hello');
    s.pressTwice(t('inbox.composer.send'));
    expect(phone.api.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('the sign-in code: filled in twice at once, and a new code by email', async () => {
    phone.session = { status: 'code', maskedEmail: 'p***@example.com' };
    phone.calls = { verifyCode: slow(), resendCode: slow(), signOut: vi.fn() };
    const s = phone.show(Code);
    s.type('12345');
    s.type('123456'); // goes in by itself
    s.type('123456'); // the autofill of some keyboards says it twice
    expect(phone.calls.verifyCode).toHaveBeenCalledTimes(1);
    const old = new ApiError('VALIDATION', 422, { details: { expired: true } });
    phone.calls.verifyCode = async () => Promise.reject(old);
    const late = phone.show(Code);
    late.type('123456');
    await settle();
    const resend = late
      .find('Pressable')
      .find((e) => e.props.accessibilityRole === 'button' && !e.props.accessibilityLabel)?.props
      .onPress as () => void; // its words are its name
    resend();
    resend();
    expect(phone.calls.resendCode).toHaveBeenCalledTimes(1);
  });

  it('Sign out, Open the reset page and the WhatsApp link act and close once', async () => {
    phone.calls = { signOut: vi.fn() };
    Object.assign(phone.router, { dismissAll: vi.fn() });
    phone.show(SignOut).pressTwice(t('account.signOut'));
    expect(phone.calls.signOut).toHaveBeenCalledTimes(1);
    phone.show(Forgot).pressTwice(t('auth.forgot.open'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
    phone.show(WhatsApp).pressTwice(t('integrations.whatsapp.computer.send'));
    expect(phone.share).toHaveBeenCalledTimes(1);
  });
});

describe('the note sheet (R-M15)', () => {
  it('asks before typed text is lost, and not for an empty one', () => {
    const s = phone.show(Note);
    s.all();
    expect(phone.guarded()).toBe(false);
    s.type('Call back');
    s.all();
    expect(phone.guarded()).toBe(true);
  });

  it('closes without a question once the note is saved', async () => {
    phone.api = { addNote: vi.fn(async () => ({})) };
    const s = phone.show(Note);
    s.type('Call back');
    s.press(t('leads.note.save'));
    await settle();
    s.all();
    expect(phone.router.back).toHaveBeenCalledTimes(1);
    expect(phone.guarded()).toBe(false);
  });

  it('keeps the text and the question when the note could not be saved', async () => {
    phone.api = {
      addNote: vi.fn(async () => {
        throw new ApiError('INTERNAL', 0, { kind: 'network' });
      }),
    };
    const s = phone.show(Note);
    s.type('Call back');
    s.press(t('leads.note.save'));
    await settle();
    s.all();
    expect(phone.router.back).not.toHaveBeenCalled();
    expect(phone.guarded()).toBe(true);
  });

  it('offline, Save is off and says why', () => {
    phone.offline = true;
    const s = phone.show(Note);
    s.type('Call back');
    expect(s.text()).toContain(t('common.offlineSave'));
    expect(() => s.press(t('leads.note.save'))).toThrow('disabled');
  });
});
