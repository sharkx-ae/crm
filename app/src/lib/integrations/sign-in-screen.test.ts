import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubCard } from '../../contracts/hub.ts';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// Connect and Reconnect on the connector screen, and the sign-in step they open, drawn (M16 S2, M20 S4).
const phone = fakePhone();
const { Platform, Linking } = await import('react-native');
const { default: Connector } = await import('../../app/integrations/[platform].tsx');
const { redirectSystemPath } = await import('../../app/+native-intent.ts');
const { default: SignIn } = await import('../../app/setup-sign-in.tsx');
const { useLinkWords } = await import('./use-link-words.ts');
const { endedSignIns, integrationsStore, linkWords } = await import(
  '../data/integrations-store.ts'
);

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

const draw = async (Screen: unknown, platform: string, on: boolean, over: Partial<HubCard>) => {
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
  const screen = phone.show(Screen);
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

const open = (platform = 'meta', on = true, over: Partial<HubCard> = {}) =>
  draw(Connector, platform, on, over);
const step = (platform = 'meta', on = true, over: Partial<HubCard> = {}) =>
  draw(SignIn, platform, on, over);
const answer = (name: string) => phone.api[name] as ReturnType<typeof vi.fn>;
const CARD_OFF = { connectEnabled: false, reasonKey: 'awaiting' };

beforeEach(() => {
  phone.me = person('manager');
  Object.assign(Platform, { OS: 'ios', Version: '18.0' });
  integrationsStore.clear();
  endedSignIns.clear();
});

describe('signing in from the app is switched on', () => {
  it.each(['manager', 'client'] as const)(
    'Connect opens step 1; Continue signs in and goes on to the choose step (%s)',
    async (role) => {
      phone.me = person(role);
      phone.browser.mockResolvedValueOnce({ type: 'success', url });
      const connector = await open();
      expect(connector.buttons()).toEqual([words.connect]);
      connector.press(words.connect);
      expect(phone.router.push).toHaveBeenCalledExactlyOnceWith({
        pathname: '/setup-sign-in',
        params: { platform: 'meta', projectId: PROJECT },
      });
      const s = await step();
      expect(s.buttons()).toEqual([words.go]);
      expect(s.text()).toContain(t('integrations.setup.step', { n: 1, total: 4 }));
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
      // In place of the sign-in step, so Back does not return to it.
      expect(phone.router.replace).toHaveBeenCalledExactlyOnceWith({
        pathname: '/setup-choose',
        params: { platform: 'meta', projectId: PROJECT, first: '1' },
      });
    },
  );

  it('two fast taps open one browser', async () => {
    const s = await step();
    s.pressTwice(words.go);
    await settle();
    expect(phone.api.startSignIn).toHaveBeenCalledTimes(1);
    expect(phone.browser).toHaveBeenCalledTimes(1);
  });

  it('a closed window is said, with Try again, and nothing is completed', async () => {
    const s = await step();
    s.press(words.go);
    await new Promise((done) => setTimeout(done, 1100)); // the wait for a late link
    expect(s.text()).toContain(t('integrations.signIn.cancelled'));
    expect(s.buttons()).toEqual([words.retry]);
    expect(phone.api.completeSignIn).not.toHaveBeenCalled();
    expect(phone.router.push).not.toHaveBeenCalled();
  });

  it('a refusal is said in plain words, and a failure never looks like success', async () => {
    phone.browser.mockResolvedValueOnce({ type: 'success', url });
    const s = await step();
    (phone.api.completeSignIn as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      connected: false,
      reason: 'no_pages',
      projectId: PROJECT,
    });
    s.press(words.go);
    await settle();
    expect(s.text()).toContain(t('integrations.reason.no_pages'));
    expect(s.text()).toContain(t('integrations.signIn.unchanged'));
    expect(s.buttons()).toEqual([words.retry]);
    expect(phone.router.replace).not.toHaveBeenCalled();
  });

  it('a Google Reconnect warns of the new key first, and shows it after', async () => {
    phone.browser.mockResolvedValueOnce({
      type: 'success',
      url: 'https://tech.sharkx.ae/api/oauth/google/app?code=C&state=S',
    });
    const s = await step('google', true, { status: 'broken', accountLabel: 'a@b.c · 1234567890' });
    expect(s.text()).toContain(t('integrations.signIn.newKey'));
    expect(phone.browser).not.toHaveBeenCalled();
    s.press(words.goGoogle);
    await settle();
    expect(phone.router.replace).toHaveBeenLastCalledWith({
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
    const s = await step();
    s.press(words.go);
    await settle();
    integrationsStore.clear();
    close({ type: 'success', url });
    await settle();
    expect(phone.api.completeSignIn).not.toHaveBeenCalled();
    expect(phone.router.replace).not.toHaveBeenCalled();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(s.text()).not.toContain(t('integrations.signIn.cancelled'));
  });

  it('offline, nothing can be started', async () => {
    phone.offline = true;
    const connector = await open();
    const s = await step();
    expect(() => connector.press(words.connect)).toThrow(/disabled/);
    expect(() => s.press(words.go)).toThrow(/disabled/);
    phone.offline = false;
  });

  it('an answer that was lost is not called a failure: the connector is asked again', async () => {
    phone.browser.mockResolvedValueOnce({ type: 'success', url });
    const s = await step();
    answer('completeSignIn').mockRejectedValueOnce(
      new ApiError('INTERNAL', 0, { kind: 'network' }),
    );
    const { version } = integrationsStore.get();
    s.press(words.go);
    await settle();
    expect(s.text()).toContain(t('integrations.signIn.lost'));
    expect(s.text()).not.toContain(t('integrations.signIn.unchanged'));
    expect(integrationsStore.get().version).toBeGreaterThan(version);
    expect(phone.router.replace).not.toHaveBeenCalled();
  });

  it.each(['startSignIn', 'completeSignIn'])(
    'switched off in the middle (%s): nothing opens and the web is offered',
    async (call) => {
      phone.browser.mockResolvedValueOnce({ type: 'success', url });
      const s = await step();
      answer(call).mockRejectedValueOnce(
        new ApiError('VALIDATION', 422, { details: { reason: 'phone_sign_in_off' } }),
      );
      s.press(words.go);
      await settle();
      expect(s.buttons()).toEqual([words.onWeb]);
      expect(phone.router.replace).not.toHaveBeenCalled();
      phone.browser.mockReset();
      phone.browser.mockResolvedValue({ type: 'cancel' });
    },
  );

  it('a phone with no browser says that it did not work', async () => {
    phone.browser.mockRejectedValueOnce(new Error('No matching browser activity found'));
    const s = await step();
    s.press(words.go);
    await settle();
    expect(s.text()).toContain(t('integrations.source.failed'));
    expect(s.text()).not.toContain('activity');
    expect(s.buttons()).toEqual([words.retry]);
  });

  it('the 401 that ends the session says nothing over the sign-in page', async () => {
    const s = await step();
    answer('startSignIn').mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    s.press(words.go);
    s.unmount();
    await settle();
    expect(phone.toast).not.toHaveBeenCalled();
    expect(phone.alert).not.toHaveBeenCalled();
  });

  it('a failure after the person went back is still told', async () => {
    let fail: (e: unknown) => void = () => undefined;
    const s = await step();
    answer('startSignIn').mockReturnValueOnce(
      new Promise((_, no) => {
        fail = no;
      }),
    );
    s.press(words.go);
    s.unmount();
    fail(new ApiError('INTERNAL', 0, { kind: 'network' }));
    await settle();
    expect(phone.toast).toHaveBeenCalledExactlyOnceWith(t('states.error.network'), 'error');
  });

  it('a connector that is not open yet cannot be signed in to by a link to this step', async () => {
    const s = await step('tiktok', true, CARD_OFF);
    expect(s.buttons()).toEqual([]);
    expect(s.text()).toContain(t('integrations.reason.awaiting'));
  });

  it('one that needs attention with its setup unfinished offers Reconnect beside Continue, as the web does', async () => {
    const s = await open('google', true, { status: 'needs_attention', accountLabel: 'a@b.c' });
    expect(s.buttons().slice(0, 2)).toEqual([t('integrations.hub.continue'), words.reconnect]);
    const primary = s.all().filter((e) => e.props.variant === 'primary' && e.props.label);
    expect(primary.map((e) => e.props.label)).toEqual([t('integrations.hub.continue')]);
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
      // Nor by a link straight to the sign-in step.
      expect((await step('meta', on, { status })).buttons()).toEqual([words.onWeb]);
      opened.mockRestore();
    },
  );
});

it('Android 12 signs in from the app', async () => {
  Object.assign(Platform, { OS: 'android', Version: 31 });
  expect((await open()).buttons()).toEqual([words.connect]);
});

// Every link that opens the app goes through here before the router sees it (M20 S3).
describe('+native-intent', () => {
  const session = (status: string) =>
    phone.show(({ status: now }: { status: 'signedIn' }) => useLinkWords(now) as never, { status });
  const link = 'https://tech.sharkx.ae/api/oauth/meta/app?code=C&state=OLD';
  beforeEach(() => {
    session('signedIn');
  });

  it.each(['signedOut', 'code'])('says nothing over the sign-in page (%s)', (status) => {
    session(status);
    expect(redirectSystemPath({ path: link, initial: false })).toBe('');
    session('signedIn'); // and it is not kept for after the sign-in
    expect(phone.alert).not.toHaveBeenCalled();
  });

  it.each(['signedIn', 'signedOut'])(
    'a link that starts the app is spoken of after the session check (%s)',
    (status) => {
      linkWords.wait();
      session('booting');
      redirectSystemPath({ path: link, initial: true });
      expect(phone.alert).not.toHaveBeenCalled();
      session(status);
      session('signedIn');
      expect(phone.alert.mock.calls).toEqual(
        status === 'signedIn' ? [[t('integrations.reason.code_expired')]] : [],
      );
    },
  );

  it('the root of the app listens, with the real session status', () => {
    const root = readFileSync('src/app/_layout.tsx', 'utf8');
    expect(root).toMatch(/^ {2}useLinkWords\(state\.status\);$/m);
  });

  it('says it once: not again after a failed session check, another client project or the next sign-in', () => {
    linkWords.wait();
    session('booting');
    redirectSystemPath({ path: link, initial: true });
    redirectSystemPath({ path: link, initial: true }); // two links, one session check: one message
    session('bootError');
    expect(phone.alert).not.toHaveBeenCalled();
    session('booting');
    session('signedIn');
    integrationsStore.forProjectChange();
    session('signedOut');
    session('signedIn');
    expect(phone.alert.mock.calls).toEqual([[t('integrations.reason.code_expired')]]);
  });

  it('keeps a sign-in link from the router and says why, without its code or state', () => {
    const secret = 'https://tech.sharkx.ae/api/oauth/meta/app?code=SECRET-CODE&state=SECRET-STATE';
    expect(redirectSystemPath({ path: secret, initial: false })).toBe('');
    expect(redirectSystemPath({ path: secret, initial: true })).toBe('/');
    expect(phone.alert.mock.calls).toEqual([
      [t('integrations.signIn.notStarted')],
      [t('integrations.reason.code_expired')],
    ]);
  });

  it.each([
    'yancrm:///',
    'yancrm://lead/00000000-0000-4000-8000-000000000001',
    'yancrm://integrations?projectId=x',
    'https://tech.sharkx.ae/p/x/integrations',
    '',
  ])('leaves %s as it is, cold and warm', (path) => {
    expect(redirectSystemPath({ path, initial: true })).toBe(path);
    expect(redirectSystemPath({ path, initial: false })).toBe(path);
    expect(phone.alert).not.toHaveBeenCalled();
  });
});
