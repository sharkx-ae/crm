import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, OTHER_PROJECT, PROJECT, person, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: Disconnect } = await import('../../app/integration-disconnect.tsx');
const { default: DeleteNumber } = await import('../../app/number-delete.tsx');

const { inboxStore } = await import('../data/inbox-store.ts');
const { contactStore } = await import('../data/contact-store.ts');
const { leadStore } = await import('../data/lead-store.ts');
const { taskStore } = await import('../data/task-store.ts');

const NUMBER = 'n1';
const numbers = [
  { id: NUMBER, label: 'Front desk', phoneE164: '+971500000001' },
  { id: 'n2', label: 'Sales', phoneE164: '+971500000002' },
];
const counts = { chats: 38, messages: 1204, files: 96, contacts: 31 };
const waiting = () => {
  let ok: (v: unknown) => void = () => undefined;
  const promise = new Promise((resolve) => {
    ok = resolve;
  });
  return { promise, ok };
};
const api = (over: object = {}) => {
  phone.api = {
    waNumbers: vi.fn(async () => ({ numbers })),
    waNumberDeleteCounts: vi.fn(async () => counts),
    disconnectIntegration: vi.fn(async () => ({})),
    deleteWaNumber: vi.fn(async () => counts),
    ...over,
  };
};

describe('the Disconnect sheet (M23-46)', () => {
  const CONFIRM = t('integrations.disconnect.confirm');
  const open = async (params: Record<string, string>) => {
    api();
    phone.params = params;
    const s = phone.show(Disconnect);
    await settle();
    return s;
  };

  it('of one number names it, and disconnects that number of that client project only', async () => {
    const s = await open({ projectId: OTHER_PROJECT, platform: 'whatsapp', numberId: NUMBER });
    expect(s.text()).toContain('Front desk');
    expect(s.text()).toContain('Marina Dental'); // the project it is for, not the open one
    s.press(CONFIRM);
    await settle();
    const calls = vi.mocked(phone.api.disconnectIntegration as () => void).mock.calls;
    expect(calls).toEqual([[OTHER_PROJECT, 'whatsapp', NUMBER]]);
  });

  it('of a platform disconnects that platform, with no number', async () => {
    const s = await open({ projectId: PROJECT, platform: 'google' });
    s.press(CONFIRM);
    await settle();
    const calls = vi.mocked(phone.api.disconnectIntegration as () => void).mock.calls;
    expect(calls).toEqual([[PROJECT, 'google', undefined]]);
  });

  it('cannot be confirmed for a number that is gone or a client project that is not in the list', async () => {
    const gone = await open({ projectId: PROJECT, platform: 'whatsapp', numberId: 'n9' });
    expect(() => gone.press(CONFIRM)).toThrow('disabled');
    const other = await open({ projectId: 'unknown', platform: 'google' });
    expect(() => other.press(CONFIRM)).toThrow('disabled');
  });
});

describe('the Delete number sheet (M23-46)', () => {
  const DELETE = t('integrations.whatsapp.delete.confirm');
  const params = { projectId: PROJECT, numberId: NUMBER };

  it('cannot be confirmed before the counts are on screen', async () => {
    const answer = waiting();
    api({ waNumberDeleteCounts: vi.fn(() => answer.promise) });
    phone.params = params;
    phone.me = person('manager');
    const s = phone.show(DeleteNumber);
    await settle();
    expect(s.text()).toContain('Front desk');
    expect(() => s.press(DELETE)).toThrow('disabled');
    answer.ok(counts);
    await settle();
    expect(s.text()).toContain('1,204');
    s.press(DELETE);
    await settle();
    expect(phone.api.deleteWaNumber).toHaveBeenCalledExactlyOnceWith(PROJECT, NUMBER);
  });

  it('nor when the counts could not be read', async () => {
    api({ waNumberDeleteCounts: vi.fn(async () => Promise.reject(new ApiError('INTERNAL', 500))) });
    phone.params = params;
    phone.me = person('manager');
    const s = phone.show(DeleteNumber);
    await settle();
    expect(() => s.press(DELETE)).toThrow('disabled');
  });

  it('a client user who opens it by a link finds nothing, and nothing is asked', async () => {
    api();
    phone.params = params;
    phone.me = person('client');
    const s = phone.show(DeleteNumber);
    await settle();
    expect(s.text()).toContain(t('shell.notFound.title'));
    expect(() => s.press(DELETE)).toThrow('nothing to press');
    expect(phone.api.waNumberDeleteCounts).not.toHaveBeenCalled();
  });
});

describe('the lists behind the sheet ask again (R-M9)', () => {
  it('a deleted number takes its chats, contacts, leads and tasks off every list', async () => {
    const asked = [inboxStore, contactStore, leadStore, taskStore].map((store) => {
      const heard = vi.fn();
      store.subscribe(heard);
      return heard;
    });
    phone.me = person('manager');
    api();
    phone.params = { projectId: PROJECT, numberId: NUMBER };
    const s = phone.show(DeleteNumber);
    await settle();
    s.press(t('integrations.whatsapp.delete.confirm'));
    await settle();
    for (const heard of asked) expect(heard).toHaveBeenCalled();
  });

  it('a disconnected number: the Inbox asks which numbers work', async () => {
    const heard = vi.fn();
    inboxStore.subscribe(heard);
    phone.me = person('manager');
    api();
    phone.params = { projectId: PROJECT, platform: 'whatsapp', numberId: NUMBER };
    const s = phone.show(Disconnect);
    await settle();
    s.press(t('integrations.disconnect.confirm'));
    await settle();
    expect(heard).toHaveBeenCalled();
  });

  it.each([
    ['Disconnect', Disconnect, 'disconnectIntegration', 'integrations.disconnect.confirm'],
    ['Delete', DeleteNumber, 'deleteWaNumber', 'integrations.whatsapp.delete.confirm'],
  ] as const)(
    '%s of one that somebody else has just removed: back to the list with a word',
    async (_n, Sheet, call, button) => {
      phone.me = person('manager');
      api({ [call]: vi.fn(async () => Promise.reject(new ApiError('NOT_FOUND', 404))) });
      phone.params = { projectId: PROJECT, platform: 'whatsapp', numberId: NUMBER };
      const s = phone.show(Sheet);
      await settle();
      s.press(t(button));
      await settle();
      expect(phone.toast).toHaveBeenCalledWith(t('states.error.notFound'), 'error');
      expect(phone.router.back).toHaveBeenCalledTimes(1);
    },
  );
});
