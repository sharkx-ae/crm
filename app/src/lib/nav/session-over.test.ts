import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { saveStatuses } from '../conversion/mapping.ts';
import { t } from '../i18n/index.ts';
import { mount } from '../testing/hooks.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';
import { userWrite } from '../users/write.ts';
import { saveThen } from './save-then.ts';

// The session can end while something is being saved: somebody signed out (the answer is dropped), or the answer itself is
// the 401 that ends it. The sign-in page is then on screen, and nothing may be told over it (M23-50).

const phone = fakePhone();
const { default: NewClient } = await import('../../app/client-new.tsx');
const { default: EditClient } = await import('../../app/client-edit.tsx');
const { default: InviteUser } = await import('../../app/user-invite.tsx');
const { default: DeleteContact } = await import('../../app/contact-delete.tsx');
const { default: MoveStage } = await import('../../app/stage-actions.tsx');
const { default: DeleteStage } = await import('../../app/stage-delete.tsx');
const { default: EditStage } = await import('../../app/stage-edit.tsx');
const { default: Choose } = await import('../../app/setup-choose.tsx');
vi.doMock('../push/flag.ts', () => ({ PUSH_ENABLED: true }));
const push = { currentStatus: vi.fn(), enablePush: vi.fn(), disablePush: vi.fn() };
vi.doMock('../push/device.ts', () => push);
const { default: Notifications } = await import('../../app/notifications.tsx');
const { default: Stages } = await import('../../app/settings/stages.tsx');
const { stagesChanged } = await import('../data/signal.ts');
const { stageStore } = await import('../data/stage-store.ts');
const { contactStore } = await import('../data/contact-store.ts');
const { useSettingSave } = await import('../../components/settings/use-setting-save.ts');

const over = [
  ['an answer dropped after a sign-out', new ApiError('INTERNAL', 0, { kind: 'stale' })],
  ['the 401 that ends the session', new ApiError('UNAUTHENTICATED', 401)],
] as const;
const server = new ApiError('INTERNAL', 500);
const NAME = 'Marina Dental';

const stages = ['New', 'Won'].map((name, position) => ({
  id: name,
  name,
  position,
  leadCount: 0,
  isDefault: false,
}));
const openStage = () => {
  stageStore.loaded(stageStore.begin(PROJECT), stages);
  phone.params = { id: 'New', projectId: PROJECT };
};

const screens = {
  'a moved stage': (error: ApiError) => {
    openStage();
    phone.api = { reorderStages: vi.fn(async () => Promise.reject(error)) };
    const s = phone.show(MoveStage);
    return { s, save: () => s.press(t('stages.moveDown')) };
  },
  'a deleted stage': async (error: ApiError) => {
    openStage();
    phone.api = {
      stages: async () => ({ stages }),
      pipeline: async () => ({ columns: stages.map((stage) => ({ stage, count: 0 })) }),
      deleteStage: vi.fn(async () => Promise.reject(error)),
    };
    const s = phone.show(DeleteStage);
    await settle();
    return { s, save: () => s.press(t('stages.confirmDelete')) };
  },
  'a renamed stage': (error: ApiError) => {
    openStage();
    phone.api = { renameStage: vi.fn(async () => Promise.reject(error)) };
    const s = phone.show(EditStage);
    s.type('Fresh', t('stages.name'));
    return { s, save: () => s.press(t('stages.renameSave')) };
  },
  'a Google customer ID': (error: ApiError) => {
    phone.params = { platform: 'google', projectId: PROJECT };
    phone.api = { saveIntegrationChoices: vi.fn(async () => Promise.reject(error)) };
    const s = phone.show(Choose);
    s.type('1234567890', t('integrations.source.google.customer'));
    return { s, save: () => s.press(t('integrations.source.saveContinue')) };
  },
  'a new client project': (error: ApiError) => {
    phone.me = person('super_admin');
    phone.api = {
      createProject: vi.fn(async () => Promise.reject(error)),
      clients: vi.fn(async () => ({ rows: [] })),
    };
    const s = phone.show(NewClient);
    s.type(NAME, t('clients.form.name'));
    s.type('Clinic', t('clients.form.industry'));
    return { s, save: () => s.press(t('clients.form.submit')) };
  },
  'an edited client project': async (error: ApiError) => {
    phone.params = { id: PROJECT };
    const saved = { id: PROJECT, name: NAME, city: 'Dubai', industry: 'Clinic' };
    phone.api = {
      project: async () => saved,
      updateClient: vi.fn(async () => Promise.reject(error)),
    };
    const s = phone.show(EditClient);
    await settle();
    s.type('Other name', t('clients.form.name'));
    return { s, save: () => s.press(t('common.saveChanges')) };
  },
  'an invited client user': (error: ApiError) => {
    phone.params = { kind: 'client' };
    phone.api = { inviteUser: vi.fn(async () => Promise.reject(error)) };
    const s = phone.show(InviteUser);
    s.type('Person', t('users.form.name'));
    s.type('person@example.com', t('users.form.email'));
    return { s, save: () => s.press(t('users.form.submit')) };
  },
  'a deleted contact': (error: ApiError) => {
    contactStore.askDelete({ id: 'c1', projectId: PROJECT, name: 'Layla', people: [{ id: 'c1' }] });
    phone.api = { deleteContact: vi.fn(async () => Promise.reject(error)) };
    const s = phone.show(DeleteContact);
    return { s, save: () => s.press(t('contacts.delete.confirm')) };
  },
};

describe.each(Object.entries(screens))('%s', (_name, open) => {
  it.each(over)('%s: no alert, no toast, no message, no way back', async (_n, error) => {
    for (const closed of [true, false]) {
      const { s, save } = await open(error);
      save();
      if (closed) s.unmount();
      await settle();
      expect(phone.alert).not.toHaveBeenCalled();
      expect(phone.toast).not.toHaveBeenCalled();
      expect(phone.router.back).not.toHaveBeenCalled();
      expect(phone.router.dismissTo).not.toHaveBeenCalled();
      if (!closed) expect(s.all().filter((e) => e.props.icon === 'alert')).toEqual([]);
      s.unmount();
    }
    // No look with the next person's session: a new client project asks once, before it is sent.
    const looks = vi.mocked(phone.api.clients as () => unknown)?.mock.calls.length ?? 0;
    expect(looks).toBe('createProject' in phone.api ? 1 : 0);
  });

  it('a server error after it was closed is still told', async () => {
    const { s, save } = await open(server);
    save();
    s.unmount();
    await settle();
    expect(phone.alert.mock.calls.length + phone.toast.mock.calls.length).toBe(1);
  });
});

describe.each([...over, ['a server error', server] as const])('%s, in a screen', (_n, error) => {
  const told = error === server ? 1 : 0;

  it('is told only when the session goes on: the stage list asked for again', async () => {
    phone.api = {
      stages: vi.fn(async () => ({ stages })),
      pipeline: async () => ({ columns: stages.map((stage) => ({ stage, count: 0 })) }),
    };
    phone.show(Stages);
    await settle();
    phone.api.stages = vi.fn(async () => Promise.reject(error));
    stagesChanged.bump();
    await settle();
    expect(phone.api.stages).toHaveBeenCalled();
    expect(phone.toast).toHaveBeenCalledTimes(told);
  });

  it('is told only when the session goes on: notifications turned on, or paused', async () => {
    push.currentStatus.mockResolvedValue('off');
    push.enablePush.mockRejectedValue(error);
    phone.api = {
      notificationPrefs: async () => ({
        muted: false,
        quietStart: null,
        quietEnd: null,
        timezone: 'UTC',
      }),
      saveNotificationPrefs: vi.fn(async () => Promise.reject(error)),
    };
    const s = phone.show(Notifications);
    await settle();
    s.press(t('notifications.turnOn'));
    await settle();
    expect(push.enablePush).toHaveBeenCalledTimes(1);
    expect(phone.alert).toHaveBeenCalledTimes(told);
    for (const e of s.find('Switch')) (e.props.onValueChange as (muted: boolean) => void)(true);
    await settle();
    expect(phone.api.saveNotificationPrefs).toHaveBeenCalledTimes(1);
    expect(phone.alert).toHaveBeenCalledTimes(2 * told);
  });
});

describe.each(over)('%s', (_name, error) => {
  const fail = async () => Promise.reject(error);
  const spies = () => ({ inSheet: vi.fn(), gone: vi.fn(), leave: vi.fn(), tell: vi.fn() });

  it.each([true, false])('says nothing in a sheet or form (open: %s)', async (open) => {
    const a = spies();
    await saveThen({ ...a, save: fail, stillOpen: () => open, failed: 'x', end: vi.fn() });
    const b = spies();
    await userWrite({
      ...b,
      kind: 'status',
      call: fail,
      done: vi.fn(),
      changed: vi.fn(),
      stillOpen: () => open,
    });
    for (const f of [...Object.values(a), ...Object.values(b)]) expect(f).not.toHaveBeenCalled();
  });

  it('says nothing in a settings form', async () => {
    const missing = vi.fn();
    const form = mount(() => useSettingSave('Business hours', true, missing));
    await form.now().save(fail);
    expect(form.now().notice).toBeNull();
    form.unmount();
    await form.now().save(fail);
    expect(phone.alert).not.toHaveBeenCalled();
    expect(missing).not.toHaveBeenCalled();
  });

  it('stops the saving of the conversion statuses without a word', async () => {
    const outcome = await saveStatuses({
      statuses: ['new', 'mql'],
      send: fail,
      onSaved: vi.fn(),
      stillOpen: () => true,
    });
    expect(outcome).toEqual({ kind: 'stopped' });
  });
});
