import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// The new task form and the chat button on a lead (phone feedback after M24).
const phone = fakePhone();
const { default: TaskNew } = await import('../../app/task-new.tsx');
const { default: Lead } = await import('../../app/lead/[id].tsx');

const NOW = new Date('2027-03-10T08:00:00Z');
const PHONE = '+971501111001';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  phone.me = person('manager');
  phone.params = { id: 'lead-1', projectId: PROJECT };
});

const form = async () => {
  const createTask = vi.fn(async () => Promise.reject(new Error('not saved')));
  phone.api = {
    tasks: async () => ({ tasks: [], assignees: [], timezone: 'Asia/Dubai' }),
    createTask,
  };
  const screen = phone.show(TaskNew);
  await settle();
  return { screen, createTask };
};

describe('new task', () => {
  it('sends the title, the lead and tomorrow 09:00 in the client zone', async () => {
    const { screen, createTask } = await form();
    screen.type('  Call back ', t('tasks.new.name'));
    screen.press(t('tasks.new.save'));
    await settle();
    expect(createTask).toHaveBeenCalledWith({
      projectId: PROJECT,
      title: 'Call back',
      assigneeId: null,
      due: '2027-03-11T09:00',
    });
  });

  it('a day before today cannot be saved', async () => {
    const { screen } = await form();
    screen.type('Call back', t('tasks.new.name'));
    screen.press(`${t('leads.edit.day')} 09`);
    expect(screen.text()).toContain(t('tasks.new.past'));
    expect(() => screen.press(t('tasks.new.save'))).toThrow('disabled');
  });
});

describe('open chat on a lead', () => {
  const lead = async (chats: { conversationId: string; contactPhone: string }[]) => {
    const inboxChats = vi.fn(async () => ({ chats, nextCursor: null }));
    phone.api = {
      inboxChats,
      lead: async () => ({
        view: 'client',
        lead: {
          id: 'lead-1',
          name: 'Layla',
          phone: PHONE,
          email: null,
          status: 'not_qualified',
          createdAt: NOW.toISOString(),
          source: 'meta',
          answers: {},
        },
        qualification: { reasons: [], mqlDefinition: '', sqlDefinition: '' },
        owners: [],
        tasks: [],
      }),
    };
    const screen = phone.show(Lead);
    await settle();
    return { screen, inboxChats };
  };

  it('asks only on the tap, and opens the chat of this number', async () => {
    const { screen, inboxChats } = await lead([{ conversationId: 'c9', contactPhone: PHONE }]);
    expect(inboxChats).not.toHaveBeenCalled();
    screen.press(t('leads.detail.openChat'));
    await settle();
    expect(phone.router.push).toHaveBeenCalledWith({
      pathname: '/chat/[id]',
      params: { id: 'c9', projectId: PROJECT },
    });
  });

  it('says so when there is no chat with this number', async () => {
    const { screen } = await lead([{ conversationId: 'c2', contactPhone: '+971509999999' }]);
    screen.press(t('leads.detail.openChat'));
    await settle();
    expect(phone.toast).toHaveBeenCalledWith(t('leads.detail.noChat'));
    expect(phone.router.push).not.toHaveBeenCalled();
  });
});
