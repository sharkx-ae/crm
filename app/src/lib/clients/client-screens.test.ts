import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, OTHER_PROJECT, PROJECT, person, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: Clients } = await import('../../app/clients.tsx');
const { default: Actions } = await import('../../app/client-actions.tsx');
const { default: NewClient } = await import('../../app/client-new.tsx');
const { default: EditClient } = await import('../../app/client-edit.tsx');
const { default: Picker } = await import('../../app/project-picker.tsx');

const NEWER = '00000000-0000-4000-8000-0000000000a3'; // made after sign-in: not among the app's own options
const row = (id: string, name: string) => ({
  id,
  name,
  city: 'Dubai',
  industry: 'Clinic',
  hasFavicon: false,
  faviconAt: null,
  leads7d: 1,
  leads28d: 2,
  leadsAll: 3,
  integrations: [],
});
const home = {
  totals: { newToday: 1, unreplied: 2, overdue: 3, toFix: 4 },
  rows: [row(PROJECT, 'Palm Fitness'), row(NEWER, 'Atlas Tours')],
};
const later = <T>() => {
  let ok: (v: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    ok = r;
  });
  return { promise, ok };
};
const mock = (f: unknown) => vi.mocked(f as () => unknown);
const ready = phone.project;

beforeEach(() => {
  phone.me = person('super_admin');
  phone.project = { ...ready, open: vi.fn(async () => true) };
  phone.params = {};
});

describe('Client projects: a tap opens the tapped one, or nothing', () => {
  const open = async () => {
    phone.api = { clients: vi.fn(async () => home) };
    const s = phone.show(Clients);
    await settle();
    return s;
  };

  it('one made after sign-in: Overview waits until it is the chosen one', async () => {
    const answer = later<boolean>();
    phone.project.open = vi.fn(() => answer.promise);
    const s = await open();
    s.press(
      'Open Atlas Tours. Dubai, Clinic. 1 leads in the last 7 days. 2 leads in the last 28 days. 3 leads in all',
    );
    await settle();
    expect(mock(phone.project.open).mock.calls[0]?.[0 as never]).toBe(NEWER);
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    answer.ok(true);
    await settle();
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/overview');
  });

  it('it could not be opened: no Overview of another client project, and a word about it', async () => {
    phone.project.open = vi.fn(async () => false);
    const s = await open();
    s.press(/^Open Atlas/);
    await settle();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(phone.toast).toHaveBeenCalledWith(t('clients.openFailed'), 'error');
  });

  it('two taps: the earlier one may not choose its client project any more, and Overview opens once', async () => {
    const wanted: (() => boolean)[] = [];
    const answers = [later<boolean>(), later<boolean>()];
    phone.project.open = vi.fn((_id: string, isCurrent: () => boolean) => {
      wanted.push(isCurrent);
      return answers[wanted.length - 1]?.promise;
    });
    const s = await open();
    s.press(/^Open Atlas/);
    s.press(/^Open Palm/);
    expect(wanted.map((w) => w())).toEqual([false, true]);
    answers[1]?.ok(true);
    answers[0]?.ok(false);
    await settle();
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
    expect(phone.toast).not.toHaveBeenCalled();
  });

  it('nothing opens after the screen was left', async () => {
    const first = later<boolean>();
    phone.project.open = vi.fn(() => first.promise);
    const s = await open();
    s.press(/^Open Atlas/);
    s.unmount();
    first.ok(true);
    await settle();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(phone.toast).not.toHaveBeenCalled();
  });

  it('no stat cards: the list starts with the search (M24 S3)', async () => {
    const s = await open();
    for (const words of ['New today', 'Unreplied chats', 'Overdue follow-ups', 'Connections to fix'])
      expect(s.text()).not.toContain(words);
    const drawn = s.all();
    const search = drawn.findIndex((e) => e.type === 'TextInput');
    const first = drawn.findIndex((e) =>
      String(e.props.accessibilityLabel).startsWith('Open Palm Fitness'),
    );
    expect(search).toBeGreaterThan(-1);
    expect(search).toBeLessThan(first);
    // Nothing with words stands above the search.
    expect(drawn.slice(0, search).filter((e) => e.type === 'RNText')).toEqual([]);
  });

  it('a manager has no New client project', async () => {
    phone.me = person('manager');
    const s = await open();
    expect(() => s.press(t('clients.new'))).toThrow('nothing to press');
  });
});

describe('the actions of one client project', () => {
  it('made after sign-in: its name is read, it is not called gone, and Open waits for it', async () => {
    phone.params = { id: NEWER };
    phone.api = { project: vi.fn(async () => ({ id: NEWER, name: 'Atlas Tours' })) };
    phone.project.open = vi.fn(async () => false);
    const s = phone.show(Actions);
    expect(s.text()).not.toContain(t('clients.gone'));
    await settle();
    expect(s.text()).toContain('Atlas Tours');
    s.press(t('clients.actions.open'));
    await settle();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(s.text()).toContain(t('clients.openFailed'));
    phone.project.open = vi.fn(async () => true);
    const again = phone.show(Actions);
    await settle();
    again.press(t('clients.actions.open'));
    await settle();
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/overview');
  });

  it('deleted meanwhile: says so, with nothing to do but Cancel; two fast taps go back once', async () => {
    phone.params = { id: NEWER };
    phone.api = { project: vi.fn(async () => Promise.reject(new ApiError('NOT_FOUND', 404))) };
    const s = phone.show(Actions);
    await settle();
    expect(s.text()).toContain(t('clients.gone'));
    expect(() => s.press(t('clients.actions.edit'))).toThrow('nothing to press');
    s.pressTwice(t('common.cancel'));
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('the project list does not load: no empty sheet', async () => {
    phone.params = { id: PROJECT };
    phone.api = { project: vi.fn(async () => ({ id: PROJECT, name: 'Palm Fitness' })) };
    phone.project = { status: 'error', error: null, reload: vi.fn(), open: vi.fn() };
    const s = phone.show(Actions);
    await settle();
    expect(s.text()).toContain('Palm Fitness');
  });
});

describe('the project picker', () => {
  it('two fast taps choose one and close one screen', () => {
    const s = phone.show(Picker);
    s.pressTwice(/^Marina Dental/);
    expect(phone.project.select).toHaveBeenCalledTimes(1);
    expect(phone.project.select).toHaveBeenCalledWith(OTHER_PROJECT);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('the list does not load: an error with a retry, not an empty sheet', () => {
    const reload = vi.fn();
    phone.project = { status: 'error', error: new ApiError('INTERNAL', 500), reload };
    const s = phone.show(Picker);
    s.press(t('common.retry'));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('a new client project', () => {
  const none = async () => ({ rows: [] });
  const fill = (name = 'Atlas Tours') => {
    const s = phone.show(NewClient);
    s.type(name, t('clients.form.name'));
    s.type('Travel', t('clients.form.industry'));
    return s;
  };

  it('two fast taps create it once', async () => {
    phone.api = { createProject: vi.fn(async () => ({ projectId: NEWER })), clients: none };
    fill().pressTwice(t('clients.form.submit'));
    await settle();
    expect(phone.api.createProject).toHaveBeenCalledTimes(1);
  });

  it('while the project list has not loaded: Overview still opens for the new one', async () => {
    const reload = vi.fn();
    phone.project = { status: 'loading', reload, open: vi.fn() };
    phone.api = { createProject: vi.fn(async () => ({ projectId: NEWER })), clients: none };
    fill().press(t('clients.form.submit'));
    await settle();
    expect(reload).toHaveBeenCalledWith(NEWER);
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/overview');
  });

  it('a lost answer and the name of one that was there before: not called created', async () => {
    phone.api = {
      createProject: vi.fn(async () =>
        Promise.reject(new ApiError('INTERNAL', 0, { kind: 'network' })),
      ),
      clients: vi.fn(async () => home),
    };
    const s = fill('Palm Fitness');
    s.press(t('clients.form.submit'));
    await settle();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(s.text()).toContain(t('clients.form.nameTaken'));
  });

  it('the lost try ends on the server after the look: the second try opens it, not "name in use"', async () => {
    let made = false;
    phone.api = {
      createProject: vi
        .fn()
        .mockRejectedValueOnce(new ApiError('INTERNAL', 0, { kind: 'timeout' }))
        .mockRejectedValue(new ApiError('CONFLICT', 409, { details: { field: 'name' } })),
      clients: vi.fn(async () => (made ? home : { ...home, rows: home.rows.slice(0, 1) })),
    };
    const s = fill();
    s.press(t('clients.form.submit'));
    await settle();
    expect(s.text()).toContain(t('clients.form.notCreated'));
    made = true;
    s.press(t('clients.form.submit'));
    await settle();
    expect(phone.project.reload).toHaveBeenCalledWith(NEWER);
    expect(phone.router.dismissTo).toHaveBeenCalledWith('/overview');
  });
});

describe('editing a client project', () => {
  const open = async (updateClient: () => Promise<unknown>) => {
    phone.params = { id: PROJECT };
    phone.api = {
      project: vi.fn(async () => row(PROJECT, 'Palm Fitness')),
      updateClient: vi.fn(updateClient),
    };
    const s = phone.show(EditClient);
    await settle();
    s.type('Palm Gym', t('clients.form.name'));
    return s;
  };

  it('two fast taps save once, and the names in the app are read again also while they load', async () => {
    const reload = vi.fn();
    const s = await open(async () => row(PROJECT, 'Palm Gym'));
    phone.project = { status: 'loading', reload, open: vi.fn() };
    s.render();
    s.pressTwice(t('common.saveChanges'));
    await settle();
    expect(phone.api.updateClient).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });

  it('deleted on the web meanwhile: back to the list with a word, not a form that can never be saved', async () => {
    const s = await open(async () => Promise.reject(new ApiError('NOT_FOUND', 404)));
    s.press(t('common.saveChanges'));
    await settle();
    expect(phone.toast).toHaveBeenCalledWith(t('clients.gone'), 'error');
    expect(phone.router.back).toHaveBeenCalledTimes(1);
  });
});
