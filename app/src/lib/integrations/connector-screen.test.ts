import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubCard } from '../../contracts/hub.ts';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, OTHER_PROJECT, PROJECT, person, settle } from '../testing/phone.ts';

// The connector's own screen, drawn: a sign-in left on the web before the account was chosen (M16 S3, R-E1).
const phone = fakePhone();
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
  go: t('integrations.hub.continue'),
  off: t('integrations.disconnect.button'),
  web: t('integrations.hub.connectOnWeb'),
  retry: t('common.retry'),
  onWeb: t('integrations.signIn.onWeb'),
};
const waiting = (platform: string) => ({
  choices: [{ id: 'a1', label: 'Account', kind: platform === 'meta' ? 'page' : 'account' }],
});
const refusal = (reason: string) => new ApiError('INTEGRATION_ERROR', 502, { details: { reason } });

const open = async (
  platform: string,
  choices: () => Promise<unknown>,
  over: Partial<HubCard> = {},
) => {
  phone.params = { platform, projectId: PROJECT };
  phone.api = {
    integrations: vi.fn(async () => ({ cards: [card(platform, over)] })),
    integrationChoices: vi.fn(choices),
    connectedForms: vi.fn(async () => ({ forms: [] })),
  };
  const screen = phone.show(Connector);
  await settle();
  return {
    ...screen,
    /** The buttons of the screen, by their words. */
    buttons: () =>
      screen
        .all()
        .filter((e) => typeof e.props.onPress === 'function' && typeof e.props.label === 'string')
        .map((e) => e.props.label),
  };
};
beforeEach(() => {
  phone.me = person('manager');
});

describe.each(['meta', 'tiktok', 'linkedin', 'snapchat'])('%s, not connected', (platform) => {
  it.each(['manager', 'client'] as const)(
    'signed in on the web, account still to choose: Continue and Disconnect (%s)',
    async (role) => {
      phone.me = person(role);
      const s = await open(platform, async () => waiting(platform));
      expect(s.buttons()).toEqual([words.go, words.off]);
      expect(s.text()).not.toContain(words.web);
      expect(phone.api.integrationChoices).toHaveBeenCalledWith(PROJECT, platform);
      s.press(words.go);
      expect(phone.router.push).toHaveBeenLastCalledWith({
        pathname: '/setup-choose',
        params: { platform, projectId: PROJECT, step: 'account', first: '1' },
      });
      s.press(words.off);
      expect(phone.router.push).toHaveBeenLastCalledWith({
        pathname: '/integration-disconnect',
        params: { platform, projectId: PROJECT },
      });
    },
  );

  it('never signed in: the web is the way, and nothing can be taken apart', async () => {
    const s = await open(platform, async () => ({ choices: [] }));
    expect(s.buttons()).toEqual([words.onWeb]);
    expect(s.text()).toContain(words.web);
  });

  it('says nothing about the web while the list is still being read', async () => {
    const s = await open(platform, () => new Promise(() => undefined));
    expect(s.buttons()).toEqual([]);
    expect(s.text()).not.toContain(words.web);
  });

  it('a sign-in the platform refuses: the web is the way, and it can be disconnected', async () => {
    const s = await open(platform, async () => Promise.reject(refusal('code_expired')));
    expect(s.buttons()).toEqual([words.onWeb, words.off]);
    expect(s.text()).toContain(words.web);
  });

  it('a list that could not be read does not send the person to the web: it can be read again', async () => {
    for (const error of [
      new ApiError('INTERNAL', 0, { kind: 'network' }),
      new ApiError('RATE_LIMITED', 429),
      refusal('platform_unavailable'),
    ]) {
      let failed = false;
      const s = await open(platform, async () => {
        if (failed) return waiting(platform);
        failed = true;
        throw error;
      });
      expect(s.buttons()).toEqual([words.retry]);
      expect(s.text()).not.toContain(words.web);
      s.press(words.retry);
      await settle();
      expect(s.buttons()).toEqual([words.go, words.off]);
    }
  });

  it('after Disconnect nothing is left to continue', async () => {
    let gone = false;
    const s = await open(platform, async () => (gone ? { choices: [] } : waiting(platform)));
    gone = true;
    integrationsStore.bump();
    await settle();
    expect(s.buttons()).toEqual([words.onWeb]);
  });
});

it('opened for another client project than the chosen one, nothing is asked or shown', async () => {
  phone.params = { platform: 'meta', projectId: OTHER_PROJECT };
  phone.api = { integrations: vi.fn(), integrationChoices: vi.fn() };
  const s = phone.show(Connector);
  await settle();
  expect(s.text()).toContain(t('integrations.wrongProject.title'));
  expect(phone.api.integrations).not.toHaveBeenCalled();
  expect(phone.api.integrationChoices).not.toHaveBeenCalled();
});

it.each([
  ['google', {}],
  ['meta', { status: 'broken' }],
  ['meta', { status: 'connected' }],
  ['meta', { connectEnabled: false }],
] as const)('%s %j: the list of accounts is not asked for', async (platform, over) => {
  await open(platform, async () => waiting(platform), over);
  expect(phone.api.integrationChoices).not.toHaveBeenCalled();
});
