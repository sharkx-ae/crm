import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n/index.ts';
import {
  canSignInHere,
  failureText,
  judgeLink,
  LINK_HOST,
  nextStep,
  readLink,
  returnAddress,
  signInOffer,
  stateOf,
  type Waiting,
  warnsNewKey,
} from './sign-in.ts';

const PLATFORMS = ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'] as const;
const ME = '00000000-0000-4000-8000-000000000001';
const link = (platform = 'meta', query = 'code=C&state=S') =>
  `https://tech.sharkx.ae/api/oauth/${platform}/app?${query}`;
const waiting: Waiting = { platform: 'meta', userId: ME, state: 'S' };
const judged = (url: string, w: Waiting | null = waiting, user = ME, spent: string | null = null) =>
  judgeLink(readLink(url), w, user, spent);

describe('which phones sign in from the app (M20 S4)', () => {
  it.each([
    ['ios', '17.4', true],
    ['ios', '17.10', true],
    ['ios', '18', true],
    ['ios', '26.1', true],
    ['ios', '17.3', false],
    ['ios', '17', false],
    ['ios', '16.7', false],
    ['android', 31, true],
    ['android', 36, true],
    ['android', 30, false],
    ['android', 24, false],
    ['web', '1', false],
    ['ios', undefined, false],
  ] as const)('%s %s: %s', (os, version, expected) => {
    expect(canSignInHere(os, version)).toBe(expected);
  });
});

describe('the link that comes back (M20 S3)', () => {
  it.each(PLATFORMS)('%s: the verified address is accepted, with what the platform sent', (p) => {
    expect(returnAddress(p)).toBe(`https://tech.sharkx.ae/api/oauth/${p}/app`);
    expect(readLink(link(p, 'code=a%2Fb&state=s.1#_=_'))).toEqual({
      kind: 'ours',
      platform: p,
      state: 's.1',
      code: 'a/b',
      error: null,
    });
  });

  it.each([
    ['yancrm://', 'yancrm://api/oauth/meta/app?code=C&state=S'],
    ['yancrm with the host', 'yancrm://tech.sharkx.ae/api/oauth/meta/app?code=C&state=S'],
    ['http', 'http://tech.sharkx.ae/api/oauth/meta/app?code=C&state=S'],
    ['another host', 'https://evil.example/api/oauth/meta/app?code=C&state=S'],
    ['a longer host', `https://${LINK_HOST}.evil.example/api/oauth/meta/app?code=C&state=S`],
    ['a subdomain', `https://x.${LINK_HOST}/api/oauth/meta/app?code=C&state=S`],
    ['a user before the host', `https://${LINK_HOST}@evil.example/api/oauth/meta/app?state=S`],
    ['a port', `https://${LINK_HOST}:444/api/oauth/meta/app?code=C&state=S`],
    ['the callback', `https://${LINK_HOST}/api/oauth/meta/callback?code=C&state=S`],
    ['a longer path', `https://${LINK_HOST}/api/oauth/meta/app/more?code=C&state=S`],
    ['a sixth platform', `https://${LINK_HOST}/api/oauth/youtube/app?code=C&state=S`],
    ['an encoded path', 'yancrm://api%2Foauth%2Fmeta%2Fapp?code=C&state=S'],
    ['a code twice', link('meta', 'code=A&code=B&state=S')],
    ['a state twice', link('meta', 'code=C&state=S&state=T')],
    ['bad encoding', link('meta', 'code=%&state=S')],
  ])('refuses %s, and keeps it out of the screens', (_why, url) => {
    expect(readLink(url)).toEqual({ kind: 'lookalike' });
    expect(judged(url)).toEqual({ ok: false });
  });

  it('leaves every other link to the app', () => {
    for (const url of ['yancrm://leads', `https://${LINK_HOST}/p/x/integrations`, '/', '']) {
      expect(readLink(url), url).toEqual({ kind: 'other' });
    }
  });

  it('accepts the state that was kept, once', () => {
    expect(judged(link())).toEqual({ ok: true, body: { state: 'S', code: 'C' } });
    expect(judged(link(), waiting, ME, 'S')).toEqual({ ok: false });
    expect(judged(link('meta', 'error=access_denied&state=S'))).toEqual({
      ok: true,
      body: { state: 'S', error: 'access_denied' },
    });
  });

  it.each([
    ['no sign-in is under way', link(), null, ME],
    ['the api has not answered yet', link(), { ...waiting, state: null }, ME],
    ['another platform', link('google'), waiting, ME],
    ['another state', link('meta', 'code=C&state=T'), waiting, ME],
    ['the state in another case', link('meta', 'code=C&state=s'), waiting, ME],
    ['no state', link('meta', 'code=C'), waiting, ME],
    ['another person signed in', link(), waiting, 'someone-else'],
  ] as const)('refuses it when %s', (_why, url, w, user) => {
    expect(judged(url, w, user)).toEqual({ ok: false });
  });
});

describe('what is opened and what is said', () => {
  it('takes the state from the sign-in address, and opens only https', () => {
    expect(stateOf('https://facebook.example/dialog?client_id=1&state=a.b')).toBe('a.b');
    expect(stateOf('http://facebook.example/dialog?state=a')).toBeNull();
    expect(stateOf('yancrm://x?state=a')).toBeNull();
    expect(stateOf('https://facebook.example/dialog')).toBeNull();
    expect(stateOf(undefined)).toBeNull();
  });

  it('offers Connect, Reconnect where the web has it, and nothing while it cannot tell', () => {
    const card = (status: 'not_connected' | 'connected' | 'broken' | 'needs_attention') => ({
      platform: 'meta' as const,
      status,
      connectEnabled: true,
    });
    const plain = { continues: false, unknown: false };
    expect(signInOffer(card('not_connected'), plain)).toBe('connect');
    expect(signInOffer(card('broken'), plain)).toBe('reconnect');
    expect(signInOffer(card('needs_attention'), plain)).toBe('reconnect');
    expect(signInOffer(card('connected'), plain)).toBeNull();
    expect(signInOffer(card('not_connected'), { ...plain, continues: true })).toBeNull();
    expect(signInOffer(card('needs_attention'), { ...plain, continues: true })).toBe('reconnect');
    expect(signInOffer(card('not_connected'), { ...plain, unknown: true })).toBeNull();
    expect(signInOffer({ ...card('broken'), connectEnabled: false }, plain)).toBeNull();
    for (const platform of ['website', 'csv', 'whatsapp'] as const) {
      expect(signInOffer({ ...card('not_connected'), platform }, plain), platform).toBeNull();
    }
  });

  it('warns of the new key before a Google Reconnect alone, and then shows it', () => {
    expect(warnsNewKey('google', 'reconnect')).toBe(true);
    expect(warnsNewKey('google', 'connect')).toBe(false);
    expect(warnsNewKey('meta', 'reconnect')).toBe(false);
    expect(nextStep('google', 'reconnect')).toEqual({ pathname: '/setup-webhook', step: null });
    expect(nextStep('google', 'connect')).toEqual({ pathname: '/setup-choose', step: null });
    expect(nextStep('meta', 'connect')).toEqual({ pathname: '/setup-choose', step: null });
    expect(nextStep('meta', 'reconnect')).toEqual({ pathname: '/setup-choose', step: 'forms' });
  });

  it('puts the api’s reason in plain words', () => {
    expect(failureText('denied')).toBe(t('integrations.signIn.cancelled'));
    expect(failureText('no_pages')).toBe(t('integrations.reason.no_pages'));
    expect(failureText('phone_sign_in_off')).toBe(t('integrations.hub.connectOnWeb'));
    expect(failureText('something_new')).toBe(t('integrations.source.failed'));
  });
});

describe('the native app (M20 S1)', () => {
  const expo = JSON.parse(readFileSync('app.json', 'utf8')).expo;

  it('iPhone claims the one domain', () => {
    expect(expo.ios.associatedDomains).toEqual([
      `applinks:${LINK_HOST}`,
      `webcredentials:${LINK_HOST}`,
    ]);
  });

  it('Android claims exactly the five paths, verified, and nothing wider', () => {
    expect(expo.android.intentFilters).toEqual([
      {
        action: 'VIEW',
        autoVerify: true,
        category: ['BROWSABLE', 'DEFAULT'],
        data: PLATFORMS.map((p) => ({
          scheme: 'https',
          host: LINK_HOST,
          path: `/api/oauth/${p}/app`,
        })),
      },
    ]);
  });

  it('the production build talks to the live web and api', () => {
    const eas = JSON.parse(readFileSync('eas.json', 'utf8'));
    expect(eas.build.production.env).toEqual({
      EXPO_PUBLIC_API_URL: `https://api.${LINK_HOST}`,
      EXPO_PUBLIC_WEB_URL: `https://${LINK_HOST}`,
    });
  });
});
