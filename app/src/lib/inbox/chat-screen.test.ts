import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: Chat } = await import('../../app/chat/[id].tsx');

const NOW = new Date().toISOString();
const page = {
  chat: {
    conversationId: 'c1',
    contactName: 'Layla',
    contactPhoneDisplay: '+971 50 000 0000',
    numberId: 'n1',
    numberLabel: 'Front desk',
    numberHealth: 'healthy',
    lastInboundAt: NOW,
    starred: false,
    lead: null,
  },
  messages: [
    {
      id: 'm1',
      direction: 'out',
      origin: 'crm',
      type: 'text',
      text: 'Hi',
      ts: NOW,
      status: 'failed',
      failure: 'unavailable',
    },
  ],
  nextCursor: null,
};
const open = async (error: ApiError) => {
  const refuse = () => Promise.reject(error);
  phone.params = { id: 'c1', projectId: PROJECT };
  phone.api = {
    inboxThread: vi.fn(async () => page),
    inboxSummary: vi.fn(async () => ({
      numbers: [],
      unreadChats: 0,
      totalChats: 0,
      servedAt: NOW,
    })),
    markChatRead: vi.fn(async () => undefined),
    retryMessage: vi.fn(refuse),
    starChat: vi.fn(refuse),
  };
  const s = phone.show(Chat);
  await settle();
  const header = s.find('StackScreen')[0]?.props.options as { headerRight: () => unknown };
  const star = phone.show(() => header.headerRight());
  return {
    'sending a message again': () => s.press(t('inbox.thread.retry')),
    'the star': () => star.press(t('inbox.star')),
    twice: () => {
      s.pressTwice(t('inbox.thread.retry'));
      star.pressTwice(t('inbox.star'));
    },
  };
};

it('two fast taps on Retry or on the star send one request (R-M16)', async () => {
  const act = await open(new ApiError('INTERNAL', 500));
  act.twice();
  await settle();
  expect(phone.api.retryMessage).toHaveBeenCalledTimes(1);
  expect(phone.api.starChat).toHaveBeenCalledTimes(1);
});

describe.each(['sending a message again', 'the star'] as const)('%s (M23-49)', (what) => {
  it('says nothing when the session was gone before the answer', async () => {
    const act = await open(new ApiError('INTERNAL', 0, { kind: 'stale' }));
    act[what]();
    await settle();
    expect(phone.alert).not.toHaveBeenCalled();
  });

  it('says that it failed otherwise', async () => {
    const act = await open(new ApiError('INTERNAL', 500));
    act[what]();
    await settle();
    expect(phone.alert).toHaveBeenCalledTimes(1);
  });
});
