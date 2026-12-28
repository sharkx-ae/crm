import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubCard } from '../../contracts/hub.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// Connect and Reconnect on the connector screen, drawn (M16 S2, M20 S4).
const phone = fakePhone();
const { Platform, Linking } = await import('react-native');
const { default: Connector } = await import('../../app/integrations/[platform].tsx');
const { integrationsStore } = await import('../data/integrations-store.ts');

const card = (platform: string, over: Partial<HubCard> = {}) => ({
  platform,
  release: 'live',
  status: 'not_connected',
  accountLabel: null,
  lastDataAt: null,
  note: null,
  connectEnabled: true,
  reasonKey: null,
  ...over,
});
const words = {
  connect: t('integrations.signIn.connect'),
  reconnect: t('integrations.signIn.reconnect'),
  go: t('integrations.source.oauth.button', { platform: t('integrations.platform.meta') }),
  goGoogle: t('integrations.source.oauth.button', { platform: t('integrations.platform.google') }),
  onWeb: t('integrations.signIn.onWeb'),
  retry: t('common.retry'),
};
const url = 'https://tech.sharkx.ae/api/oauth/meta/app?code=C&state=S';

const open = async (platform = 'meta', on = true, over: Partial<HubCard> = {}) => {
  phone.params = { platform, projectId: PROJECT };
  phone.api = {
    integrations: vi.fn(async () => ({
      cards: [card(platform, over)],
      ...(on ? { phoneSignIn: true } : {}),
    })),
    integrationChoices: vi.fn(async () => ({ choices: [] })),
    connectedForms: vi.fn(async () => ({ forms: [{ id: 'f' }] })),
    startSignIn: vi.fn(async () => ({ oauthUrl: 'https://platform.example/d?state=S' })),
    completeSignIn: vi.fn(async () => ({ connected: true, reason: null, projectId: PROJECT })),
  };
  const screen = phone.show(Connector);
  await settle();
  return {
    ...screen,
    buttons: () =>
      screen
        .all()
        .filter((e) => typeof e.props.onPress === 'function' && typeof e.props.label === 'string')
        .map((e) => e.props.label),
  };
};

beforeEach(() => {
  phone.me = person('manager');
  Object.assign(Platform, { OS: 'ios', Version: '18.0' });
  integrationsStore.clear();
});

describe('signing in from the app is switched on', () => {
  it.each(['manager', 'client'] as const)(
    'Connect, then Continue, then the choose step (%s)',
    async (role) => {
      phone.me = person(role);
      phone.browser.mockResolvedValueOnce({ type: 'success', url });
      const s = await open();
      expect(s.buttons()).toEqual([words.connect]);
      s.press(words.connect);
      expect(s.text()).toContain(t('integrations.source.oauth.meta'));
      expect(s.text()).not.toContain(t('integrations.hub.connectOnWeb'));
      expect(phone.api.startSignIn).not.toHaveBeenCalled();
      s.press(words.go);
      await settle();
      expect(phone.browser).toHaveBeenCalledExactlyOnceWith(
        'https://platform.example/d?state=S',
        'https://tech.sharkx.ae/api/oauth/meta/app',
        { preferUniversalLinks: true },
      );
      expect(phone.api.completeSignIn).toHaveBeenCalledExactlyOnceWith('meta', {
        state: 'S',
        code: 'C',
      });
      expect(phone.router.push).toHaveBeenCalledExactlyOnceWith({
        pathname: '/setup-choose',
        params: { platform: 'meta', projectId: PROJECT },
      });
    },
  );

  it('two fast taps open one browser', async () => {
    const s = await open();
    s.press(words.connect);
    s.pressTwice(words.go);
    await settle();
    expect(phone.api.startSignIn).toHaveBeenCalledTimes(1);
    expect(phone.browser).toHaveBeenCalledTimes(1);
  });

  it('a closed window is said, with Try again, and nothing is completed', async () => {
    const s = await open();
    s.press(words.connect);
    s.press(words.go);
    await new Promise((done) => setTimeout(done, 1100)); // the wait for a late link
    expect(s.text()).toContain(t('integrations.signIn.cancelled'));
    expect(s.buttons()).toEqual([words.retry]);
    expect(phone.api.completeSignIn).not.toHaveBeenCalled();
    expect(phone.router.push).not.toHaveBeenCalled();
  });

  it('a refusal is said in plain words, and a failure never looks like success', async () => {
    phone.browser.mockResolvedValueOnce({ type: 'success', url });
    const s = await open();
    (phone.api.completeSignIn as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      connected: false,
      reason: 'no_pages',
    });
    s.press(words.connect);
    s.press(words.go);
    await settle();
    expect(s.text()).toContain(t('integrations.reason.no_pages'));
    expect(phone.router.push).not.toHaveBeenCalled();
  });

  it('a Google Reconnect warns of the new key first, and shows it after', async () => {
    phone.browser.mockResolvedValueOnce({
      type: 'success',
      url: 'https://tech.sharkx.ae/api/oauth/google/app?code=C&state=S',
    });
    const s = await open('google', true, { status: 'broken', accountLabel: 'a@b.c · 1234567890' });
    s.press(words.reconnect);
    expect(s.text()).toContain(t('integrations.signIn.newKey'));
    expect(phone.browser).not.toHaveBeenCalled();
    s.press(words.goGoogle);
    await settle();
    expect(phone.router.push).toHaveBeenLastCalledWith({
      pathname: '/setup-webhook',
      params: { platform: 'google', projectId: PROJECT },
    });
  });

  it('after sign-out while the window is open, the answer does nothing', async () => {
    let close: (r: { type: string; url?: string }) => void = () => undefined;
    phone.browser.mockImplementationOnce(
      () =>
        new Promise((done) => {
          close = done;
        }),
    );
    const s = await open();
    s.press(words.connect);
    s.press(words.go);
    await settle();
    integrationsStore.clear();
    close({ type: 'success', url });
    await settle();
    expect(phone.api.completeSignIn).not.toHaveBeenCalled();
    expect(phone.router.push).not.toHaveBeenCalled();
    expect(s.text()).not.toContain(t('integrations.signIn.cancelled'));
  });

  it('offline, nothing can be started', async () => {
    phone.offline = true;
    const s = await open();
    expect(() => s.press(words.connect)).toThrow(/disabled/);
    phone.offline = false;
  });
});

describe.each([
  ['the setting is off', false, { OS: 'ios', Version: '18.0' }],
  ['an iPhone below 17.4', true, { OS: 'ios', Version: '17.3' }],
  ['Android 11', true, { OS: 'android', Version: 30 }],
])('%s', (_why, on, os) => {
  it.each(['not_connected', 'broken'] as const)(
    '%s: Connect on the web opens the client project’s page',
    async (status) => {
      Object.assign(Platform, os);
      const opened = vi.spyOn(Linking, 'openURL');
      const s = await open('meta', on, { status });
      expect(s.buttons()).toContain(words.onWeb);
      expect(s.buttons()).not.toContain(words.connect);
      expect(s.buttons()).not.toContain(words.reconnect);
      expect(s.text()).toContain(
        t(
          status === 'broken' ? 'integrations.hub.reconnectOnWeb' : 'integrations.hub.connectOnWeb',
        ),
      );
      s.press(words.onWeb);
      expect(opened).toHaveBeenCalledWith(`https://crm.example.com/p/${PROJECT}/integrations`);
      expect(phone.api.startSignIn).not.toHaveBeenCalled();
      expect(phone.browser).not.toHaveBeenCalled();
      opened.mockRestore();
    },
  );
});

it('Android 12 signs in from the app', async () => {
  Object.assign(Platform, { OS: 'android', Version: 31 });
  expect((await open()).buttons()).toEqual([words.connect]);
});
