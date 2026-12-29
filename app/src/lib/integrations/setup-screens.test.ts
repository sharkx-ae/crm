import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

// The two setup screens, drawn: what the person sees after each answer (M16 S3, R-E2, R-E3).
const phone = fakePhone();
const { default: Choose } = await import('../../app/setup-choose.tsx');
const { default: Fields } = await import('../../app/setup-fields.tsx');
const { setupStore } = await import('../data/setup-store.ts');
const { integrationsStore } = await import('../data/integrations-store.ts');
const { wordsOf } = await import('./setup.ts');
afterEach(() => setupStore.clear());

const ACCOUNT = { id: 'a1', label: 'Account', kind: 'account' };
const over = [
  ['dropped after a sign-out', new ApiError('INTERNAL', 0, { kind: 'stale' })],
  ['the 401 that ends the session', new ApiError('UNAUTHENTICATED', 401)],
] as const;
const later = () => {
  let fail: (e: unknown) => void = () => undefined;
  const promise = new Promise<never>((_, reject) => {
    fail = reject;
  });
  return { promise, fail };
};

describe.each(['tiktok', 'linkedin', 'snapchat'] as const)('choosing for %s', (platform) => {
  const w = wordsOf(platform);
  const open = async (
    step: 'account' | 'forms',
    answers: unknown[][],
    status = 'not_connected',
  ) => {
    phone.params = { platform, projectId: PROJECT, step };
    let i = 0;
    phone.api = {
      integrationChoices: vi.fn(async () => ({ choices: answers[i++] ?? [] })),
      saveIntegrationChoices: vi.fn(async () => ({ ok: true })),
      integrations: vi.fn(async () => ({ cards: [{ platform, status }] })),
    };
    const s = phone.show(Choose);
    await settle();
    return s;
  };

  it('no account: says that there is no account', async () => {
    const s = await open('account', [[]]);
    expect(s.text()).toContain(w.none);
    expect(s.text()).not.toContain(w.noForms);
    // The way on is another account: back to step 1.
    s.press(t('integrations.source.signInAgain'));
    expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith({
      pathname: '/setup-sign-in',
      params: { platform, projectId: PROJECT },
    });
  });

  it('somebody else connected the account meanwhile, and it has no form: says so, at opening and after Check again', async () => {
    const before = integrationsStore.get().version;
    const s = await open('account', [[], []], 'connected');
    const { version } = integrationsStore.get();
    for (let i = 0; i < 2; i++) {
      expect(s.text()).toContain(w.noForms);
      expect(s.text()).not.toContain(w.none);
      s.press(t('integrations.source.checkAgain'));
      await settle();
    }
    expect(version).toBeGreaterThan(before); // the connector screen asks again
  });

  it('the account was free at opening and is connected at Check again', async () => {
    const s = await open('account', [[], []]);
    expect(s.text()).toContain(w.none);
    phone.api.integrations = async () => ({ cards: [{ platform, status: 'connected' }] });
    s.press(t('integrations.source.checkAgain'));
    await settle();
    expect(s.text()).toContain(w.noForms);
  });

  it('an account without forms: says that there is no form, also after Check again', async () => {
    const s = await open('forms', [[], []]);
    expect(s.text()).toContain(w.noForms);
    s.press(t('integrations.source.checkAgain'));
    await settle();
    expect(s.text()).toContain(w.noForms);
    expect(s.text()).not.toContain(w.none);
  });

  it('the account just saved has no forms: says so, and never that there is no account', async () => {
    const s = await open('account', [[ACCOUNT], []]);
    s.press(ACCOUNT.label);
    s.press(w.connect);
    await settle();
    expect(phone.api.saveIntegrationChoices).toHaveBeenCalledWith(PROJECT, platform, ['a1']);
    expect(s.text()).toContain(w.noForms);
    expect(s.text()).not.toContain(w.none);
  });
});

it.each(over)('choosing: %s, after the screen closed: nothing is told', async (_n, error) => {
  phone.params = { platform: 'tiktok', projectId: PROJECT, step: 'account' };
  const a = later();
  phone.api = {
    integrationChoices: vi.fn(async () => ({ choices: [ACCOUNT] })),
    saveIntegrationChoices: vi.fn(() => a.promise),
  };
  const s = phone.show(Choose);
  await settle();
  s.press(ACCOUNT.label);
  s.press(wordsOf('tiktok').connect);
  s.unmount();
  a.fail(error);
  await settle();
  expect(phone.toast).not.toHaveBeenCalled();
});

describe('the fields', () => {
  const SAVE = t('integrations.source.mapping.save');
  const gone = new ApiError('NOT_FOUND', 404);
  const down = new ApiError('INTERNAL', 500);
  const open = async (save: (id: string) => Promise<unknown>) => {
    phone.params = { platform: 'meta', projectId: PROJECT };
    phone.api = {
      connectedForms: vi.fn(async () => ({
        forms: ['f1', 'f2', 'f3'].map((id) => ({
          id,
          name: `Form ${id}`,
          mapping: { Q: 'custom' },
        })),
      })),
      saveFormMapping: vi.fn(save),
    };
    const s = phone.show(Fields);
    await settle();
    for (const id of ['f1', 'f2', 'f3']) setupStore.setTarget(id, 'Q', 'notes');
    return s;
  };
  const sent = () =>
    vi.mocked(phone.api.saveFormMapping as (id: string) => unknown).mock.calls.map((c) => c[0]);
  const failedText = (names: string) => t('integrations.source.error.saveFields', { form: names });
  const failing = (errors: Record<string, ApiError>) => async (id: string) => {
    if (errors[id]) throw errors[id];
  };

  it('all saved: says so once and goes back to the connector', async () => {
    const s = await open(async () => undefined);
    s.press(SAVE);
    await settle();
    expect(sent()).toEqual(['f1', 'f2', 'f3']);
    expect(phone.toast.mock.calls).toEqual([[t('integrations.source.mapping.saved')]]);
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('one form gone: the others are saved, it is named as an error, never as saved', async () => {
    const s = await open(failing({ f1: gone }));
    s.press(SAVE);
    await settle();
    expect(sent()).toEqual(['f1', 'f2', 'f3']);
    expect(phone.toast).toHaveBeenCalledTimes(1);
    expect(phone.toast).toHaveBeenCalledWith(
      expect.stringContaining(failedText('Form f1')),
      'error',
    );
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('a form that could not be saved: the screen stays with what was chosen, and Save tries again', async () => {
    const errors: Record<string, ApiError> = { f1: gone, f2: down };
    const s = await open(failing(errors));
    s.press(SAVE);
    await settle();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
    expect(s.all().some((e) => String(e.props.text).includes(failedText('Form f1, Form f2')))).toBe(
      true,
    );
    expect(setupStore.get().drafts).toEqual({
      f1: { Q: 'notes' },
      f2: { Q: 'notes' },
      f3: { Q: 'notes' },
    });
    delete errors.f2;
    s.press(SAVE);
    await settle();
    expect(sent()).toEqual(['f1', 'f2', 'f3', 'f1', 'f2', 'f3']);
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('leaving asks only about what is not saved', async () => {
    const errors: Record<string, ApiError> = { f3: down };
    const s = await open(failing(errors));
    expect(phone.guarded()).toBe(true);
    s.press(SAVE);
    await settle();
    s.all();
    expect(phone.guarded()).toBe(true); // form 3
    setupStore.setTarget('f3', 'Q', 'custom'); // its change is taken back: forms 1 and 2 are saved
    s.all();
    expect(phone.guarded()).toBe(false);
  });

  it('left while it saves: the later forms are still saved, and the one that failed is told', async () => {
    const a = later();
    const s = await open((id) => (id === 'f1' ? a.promise : Promise.resolve()));
    s.press(SAVE);
    s.unmount();
    a.fail(down);
    await settle();
    expect(sent()).toEqual(['f1', 'f2', 'f3']);
    expect(phone.toast.mock.calls).toEqual([
      [expect.stringContaining(failedText('Form f1')), 'error'],
    ]);
    expect(phone.router.dismissTo).not.toHaveBeenCalled();
  });

  it.each(over)('%s: nothing more is sent, and nothing is told', async (_n, error) => {
    const a = later();
    const s = await open((id) => (id === 'f1' ? a.promise : Promise.resolve()));
    s.press(SAVE);
    s.unmount(); // the sign-in page is on screen
    a.fail(error);
    await settle();
    expect(sent()).toEqual(['f1']);
    expect(phone.toast).not.toHaveBeenCalled();
  });
});

// The mockup's "done" (M13): the first setup ends with it, and it is only said when it is so.
describe('the end of a first setup', () => {
  const DONE = t('integrations.wizard.done.button');
  const open = async (platform: string, forms: string[], first = true) => {
    phone.params = { platform, projectId: PROJECT, ...(first ? { first: '1' } : {}) };
    phone.api = {
      connectedForms: vi.fn(async () => ({
        forms: forms.map((id) => ({ id, name: id, mapping: { Q: 'custom' } })),
      })),
      saveFormMapping: vi.fn(async () => undefined),
    };
    const s = phone.show(Fields);
    await settle();
    return s;
  };
  const connected = (platform: 'meta' | 'google') =>
    t('integrations.wizard.done.title', { platform: t(`integrations.platform.${platform}`) });

  it.each([t('integrations.source.mapping.save'), t('integrations.source.skip')])(
    '%s: says that the platform is connected, and Done goes to the connector',
    async (button) => {
      const s = await open('meta', ['f1']);
      s.press(button);
      await settle();
      expect(s.text()).toContain(connected('meta'));
      expect(phone.router.dismissTo).not.toHaveBeenCalled();
      s.press(DONE);
      expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
    },
  );

  it('no form was chosen: nothing arrives, so it is not called connected', async () => {
    const s = await open('meta', []);
    s.press(t('integrations.setup.done'));
    expect(s.text()).not.toContain(connected('meta'));
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('Google has no form before its first lead, and is connected', async () => {
    const s = await open('google', []);
    s.press(t('integrations.setup.done'));
    expect(s.text()).toContain(connected('google'));
  });

  it('a later change of the fields goes straight back', async () => {
    const s = await open('meta', ['f1'], false);
    s.press(t('integrations.source.skip'));
    expect(phone.router.dismissTo).toHaveBeenCalledTimes(1);
  });
});

it('a sign-in the platform no longer accepts: Sign in again opens step 1 from here', async () => {
  phone.params = { platform: 'meta', projectId: PROJECT, step: 'forms' };
  phone.api = {
    integrationChoices: async () => {
      throw new ApiError('INTEGRATION_ERROR', 502, { details: { reason: 'page_access_lost' } });
    },
  };
  const s = phone.show(Choose);
  await settle();
  s.press(t('integrations.source.signInAgain'));
  expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith({
    pathname: '/setup-sign-in',
    params: { platform: 'meta', projectId: PROJECT },
  });
});
