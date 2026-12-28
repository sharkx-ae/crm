import { describe, expect, it } from 'vitest';
import {
  apiSchema,
  automationEnabled,
  linkedinEnvOf,
  metaEnvOf,
  parseEnv,
  snapchatEnvOf,
  testSchema,
  tiktokEnvOf,
  workerSchema,
} from './env.ts';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5433/sharkx',
  APP_URL: 'http://localhost:3000',
  INTERNAL_API_TOKEN: 'x'.repeat(32),
};

describe('api env', () => {
  it('accepts a valid local api env with defaults', () => {
    const env = parseEnv(apiSchema, base, 'api');
    expect(env.APP_ENV).toBe('local');
    expect(env.PORT).toBe(4000);
  });

  it('lists every missing variable in one readable error', () => {
    expect(() => parseEnv(apiSchema, {}, 'api')).toThrow(/DATABASE_URL[\s\S]*APP_URL/);
  });

  it('requires email settings outside local', () => {
    expect(() => parseEnv(workerSchema, { ...base, APP_ENV: 'staging' }, 'worker')).toThrow(
      /RESEND_API_KEY[\s\S]*EMAIL_FROM[\s\S]*ALERT_EMAIL/,
    );
  });

  it('refuses a test database not named *_test', () => {
    expect(() =>
      parseEnv(testSchema, { TEST_DATABASE_URL: 'postgres://u:p@localhost/sharkx' }, 'test'),
    ).toThrow(/_test/);
  });
});

const KEY = `k1:${Buffer.alloc(32, 7).toString('base64')}`;
const meta = {
  META_APP_ID: '1234567890',
  META_APP_SECRET: 'a'.repeat(32),
  META_WEBHOOK_VERIFY_TOKEN: 'v'.repeat(32),
};
const email = { RESEND_API_KEY: 'x', EMAIL_FROM: 'SharkX <a@b.co>', ALERT_EMAIL: 'a@b.co' };

describe('Meta and token key env (F3a)', () => {
  it('is off by default: no Meta variables is valid, even on production', () => {
    const env = parseEnv(apiSchema, base, 'api');
    expect(env.META_APP_ID).toBeUndefined();
    expect(env.META_GRAPH_VERSION).toBe('v27.0');
    expect(env.META_ONBOARDING_LIMITED).toBe(false);
    expect(env.TICKET_EMAILS_ENABLED).toBe(false); // R19: paused until a developer turns it on
    const prod = { ...base, ...email, APP_ENV: 'production', TOKEN_ENC_KEY: KEY };
    expect(() => parseEnv(apiSchema, prod, 'api')).not.toThrow();
  });

  it('api Meta group is all-or-none', () => {
    expect(() =>
      parseEnv(apiSchema, { ...base, ...meta, TOKEN_ENC_KEY: KEY }, 'api'),
    ).not.toThrow();
    for (const drop of Object.keys(meta)) {
      const partial = Object.fromEntries(Object.entries(meta).filter(([k]) => k !== drop));
      expect(
        () => parseEnv(apiSchema, { ...base, ...partial, TOKEN_ENC_KEY: KEY }, 'api'),
        drop,
      ).toThrow(new RegExp(`${drop}: required when`));
    }
  });

  it('worker needs the app id and secret together, not the verify token', () => {
    const { META_WEBHOOK_VERIFY_TOKEN: _t, ...pair } = meta;
    expect(() =>
      parseEnv(workerSchema, { ...base, ...pair, TOKEN_ENC_KEY: KEY }, 'worker'),
    ).not.toThrow();
    expect(() =>
      parseEnv(workerSchema, { ...base, META_APP_ID: pair.META_APP_ID }, 'worker'),
    ).toThrow(/META_APP_SECRET: required when/);
  });

  it('checks the formats', () => {
    const ok = { ...base, ...meta, TOKEN_ENC_KEY: KEY };
    expect(() => parseEnv(apiSchema, { ...ok, META_APP_ID: 'abc' }, 'api')).toThrow(/META_APP_ID/);
    expect(() => parseEnv(apiSchema, { ...ok, META_WEBHOOK_VERIFY_TOKEN: 'short' }, 'api')).toThrow(
      /META_WEBHOOK_VERIFY_TOKEN/,
    );
    expect(() => parseEnv(apiSchema, { ...ok, META_GRAPH_VERSION: '27' }, 'api')).toThrow(
      /META_GRAPH_VERSION/,
    );
    expect(
      parseEnv(apiSchema, { ...ok, META_GRAPH_VERSION: 'v28.0' }, 'api').META_GRAPH_VERSION,
    ).toBe('v28.0');
    expect(
      parseEnv(apiSchema, { ...ok, META_ONBOARDING_LIMITED: 'true' }, 'api')
        .META_ONBOARDING_LIMITED,
    ).toBe(true);
    expect(() => parseEnv(apiSchema, { ...ok, META_ONBOARDING_LIMITED: 'yes' }, 'api')).toThrow(
      /META_ONBOARDING_LIMITED/,
    );
  });

  it('TOKEN_ENC_KEY is required when Meta is configured and outside local', () => {
    expect(() => parseEnv(apiSchema, { ...base, ...meta }, 'api')).toThrow(
      /TOKEN_ENC_KEY: required when META_APP_SECRET is set/,
    );
    expect(() => parseEnv(apiSchema, { ...base, ...email, APP_ENV: 'staging' }, 'api')).toThrow(
      /TOKEN_ENC_KEY: required when APP_ENV=staging/,
    );
    expect(() =>
      parseEnv(workerSchema, { ...base, ...email, APP_ENV: 'production' }, 'worker'),
    ).toThrow(/TOKEN_ENC_KEY/);
  });

  it('TOKEN_ENC_KEY must be a valid keyring, and the error never shows the key', () => {
    const bad = `k1:${Buffer.alloc(31, 9).toString('base64')}`;
    try {
      parseEnv(apiSchema, { ...base, TOKEN_ENC_KEY: bad }, 'api');
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toMatch(/TOKEN_ENC_KEY: key must be 32 bytes/);
      expect((e as Error).message).not.toContain(bad.split(':')[1]);
    }
    expect(() =>
      parseEnv(apiSchema, { ...base, TOKEN_ENC_KEY: KEY, TOKEN_ENC_KEYS_OLD: KEY }, 'api'),
    ).toThrow(/unique/);
    const old = `k0:${Buffer.alloc(32, 1).toString('base64')}`;
    expect(() =>
      parseEnv(apiSchema, { ...base, TOKEN_ENC_KEY: KEY, TOKEN_ENC_KEYS_OLD: old }, 'api'),
    ).not.toThrow();
  });

  it('metaEnvOf is null unless the app id and secret are present', () => {
    const base2 = { META_GRAPH_VERSION: 'v27.0' };
    expect(metaEnvOf(base2)).toBeNull();
    expect(
      metaEnvOf({ ...base2, META_APP_ID: '1', META_APP_SECRET: 's'.repeat(16) }),
    ).toMatchObject({ appId: '1', graphVersion: 'v27.0', limited: false });
  });

  it('META_LEAD_CONFIG_ID is optional and not part of the Meta group', () => {
    const ok = { ...base, ...meta, TOKEN_ENC_KEY: KEY };
    const id = '424242';
    expect(parseEnv(apiSchema, ok, 'api').META_LEAD_CONFIG_ID).toBeUndefined();
    expect(parseEnv(apiSchema, { ...ok, META_LEAD_CONFIG_ID: id }, 'api').META_LEAD_CONFIG_ID).toBe(
      id,
    );
    expect(() => parseEnv(apiSchema, { ...ok, META_LEAD_CONFIG_ID: 'abc' }, 'api')).toThrow(
      /META_LEAD_CONFIG_ID/,
    );
    expect(
      metaEnvOf({
        META_GRAPH_VERSION: 'v27.0',
        META_APP_ID: '1',
        META_APP_SECRET: 's'.repeat(16),
        META_LEAD_CONFIG_ID: id,
      })?.leadConfigId,
    ).toBe(id);
  });
});

describe('TikTok env (F9a)', () => {
  const tiktok = { TIKTOK_APP_ID: '7000000000000', TIKTOK_APP_SECRET: 's'.repeat(16) };

  it('is off by default, and valid on production without it', () => {
    const env = parseEnv(apiSchema, base, 'api');
    expect(env.TIKTOK_APP_ID).toBeUndefined();
    const prod = { ...base, ...email, APP_ENV: 'production', TOKEN_ENC_KEY: KEY };
    expect(() => parseEnv(apiSchema, prod, 'api')).not.toThrow();
  });

  it('is all-or-none, on the api and on the worker', () => {
    for (const schema of [apiSchema, workerSchema]) {
      const label = schema === apiSchema ? 'api' : 'worker';
      expect(() =>
        parseEnv(schema, { ...base, ...tiktok, TOKEN_ENC_KEY: KEY }, label),
      ).not.toThrow();
      expect(() =>
        parseEnv(schema, { ...base, TIKTOK_APP_ID: tiktok.TIKTOK_APP_ID }, label),
      ).toThrow(/TIKTOK_APP_SECRET: required when/);
      expect(() =>
        parseEnv(schema, { ...base, TIKTOK_APP_SECRET: tiktok.TIKTOK_APP_SECRET }, label),
      ).toThrow(/TIKTOK_APP_ID: required when/);
    }
  });

  it('needs TOKEN_ENC_KEY when the secret is set (the access token is stored sealed)', () => {
    expect(() => parseEnv(apiSchema, { ...base, ...tiktok }, 'api')).toThrow(
      /TOKEN_ENC_KEY: required when TIKTOK_APP_SECRET is set/,
    );
  });

  it('tiktokEnvOf is null unless the app id and secret are both present', () => {
    expect(tiktokEnvOf({})).toBeNull();
    expect(tiktokEnvOf({ TIKTOK_APP_ID: tiktok.TIKTOK_APP_ID })).toBeNull();
    expect(tiktokEnvOf(tiktok)).toEqual({
      appId: tiktok.TIKTOK_APP_ID,
      appSecret: tiktok.TIKTOK_APP_SECRET,
    });
  });
});

describe.each([
  [
    'LinkedIn',
    { LINKEDIN_CLIENT_ID: 'li-client-0001', LINKEDIN_CLIENT_SECRET: 's'.repeat(16) },
    'LINKEDIN_CLIENT_ID',
    'LINKEDIN_CLIENT_SECRET',
    linkedinEnvOf,
  ],
  [
    'Snapchat',
    { SNAPCHAT_CLIENT_ID: 'sc-client-0001', SNAPCHAT_CLIENT_SECRET: 's'.repeat(16) },
    'SNAPCHAT_CLIENT_ID',
    'SNAPCHAT_CLIENT_SECRET',
    snapchatEnvOf,
  ],
] as const)('%s env (F9b)', (_name, rawCreds, idKey, secretKey, rawEnvOf) => {
  const creds: Record<string, string> = rawCreds;
  const envOf = rawEnvOf as (e: Record<string, string | undefined>) => unknown;
  it('is off by default, and valid on production without it', () => {
    const env = parseEnv(apiSchema, base, 'api') as Record<string, unknown>;
    expect(env[idKey]).toBeUndefined();
    const prod = { ...base, ...email, APP_ENV: 'production', TOKEN_ENC_KEY: KEY };
    expect(() => parseEnv(apiSchema, prod, 'api')).not.toThrow();
  });

  it('is all-or-none, on the api and on the worker', () => {
    for (const schema of [apiSchema, workerSchema]) {
      const label = schema === apiSchema ? 'api' : 'worker';
      expect(() =>
        parseEnv(schema, { ...base, ...creds, TOKEN_ENC_KEY: KEY }, label),
      ).not.toThrow();
      expect(() => parseEnv(schema, { ...base, [idKey]: creds[idKey] }, label)).toThrow(
        new RegExp(`${secretKey}: required when`),
      );
      expect(() => parseEnv(schema, { ...base, [secretKey]: creds[secretKey] }, label)).toThrow(
        new RegExp(`${idKey}: required when`),
      );
    }
  });

  it('needs TOKEN_ENC_KEY when the secret is set (the access token is stored sealed)', () => {
    expect(() => parseEnv(apiSchema, { ...base, ...creds }, 'api')).toThrow(
      new RegExp(`TOKEN_ENC_KEY: required when ${secretKey} is set`),
    );
  });

  it('is read only when the id and the secret are both present', () => {
    expect(envOf({})).toBeNull();
    expect(envOf({ [idKey]: creds[idKey] })).toBeNull();
    expect(envOf(creds)).toEqual({ clientId: creds[idKey], clientSecret: creds[secretKey] });
  });
});

describe('automationEnabled', () => {
  it('is off in the api and the worker, and on while Vitest is running', () => {
    expect(automationEnabled('')).toBe(false);
    expect(automationEnabled('false')).toBe(false);
    expect(automationEnabled('true')).toBe(true);
    expect(automationEnabled()).toBe(true);
  });
});

describe('the other lead platforms keep their own groups apart (F9b)', () => {
  it('a LinkedIn pair does not satisfy a Snapchat pair, and neither needs TikTok', () => {
    const li = { LINKEDIN_CLIENT_ID: 'li-client-0001', LINKEDIN_CLIENT_SECRET: 's'.repeat(16) };
    expect(() =>
      parseEnv(
        apiSchema,
        { ...base, ...li, SNAPCHAT_CLIENT_ID: 'sc-client-0001', TOKEN_ENC_KEY: KEY },
        'api',
      ),
    ).toThrow(/SNAPCHAT_CLIENT_SECRET: required when/);
    expect(() => parseEnv(apiSchema, { ...base, ...li, TOKEN_ENC_KEY: KEY }, 'api')).not.toThrow();
  });
});

describe('MOBILE_DEV_LOGIN (a sign-in without a password, development only)', () => {
  const email = {
    RESEND_API_KEY: 'k',
    EMAIL_FROM: 'a@b.co',
    ALERT_EMAIL: 'a@b.co',
    TOKEN_ENC_KEY: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  };
  const withFlag = (extra: Record<string, string>) =>
    parseEnv(apiSchema, { ...base, ...extra }, 'api');

  it('is off by default and only the exact word true turns it on', () => {
    expect(withFlag({}).MOBILE_DEV_LOGIN).toBe(false);
    expect(withFlag({ MOBILE_DEV_LOGIN: 'false' }).MOBILE_DEV_LOGIN).toBe(false);
    expect(withFlag({ MOBILE_DEV_LOGIN: 'true' }).MOBILE_DEV_LOGIN).toBe(true);
    for (const loose of ['1', 'yes', 'TRUE', 'on']) {
      expect(() => withFlag({ MOBILE_DEV_LOGIN: loose }), loose).toThrow(/MOBILE_DEV_LOGIN/);
    }
  });

  it('refuses to start on staging or production, however it is set', () => {
    for (const appEnv of ['staging', 'production']) {
      expect(
        () => withFlag({ APP_ENV: appEnv, MOBILE_DEV_LOGIN: 'true', ...email }),
        appEnv,
      ).toThrow(/MOBILE_DEV_LOGIN/);
      // off is fine there
      expect(withFlag({ APP_ENV: appEnv, ...email }).MOBILE_DEV_LOGIN).toBe(false);
    }
  });

  it('refuses to start in a production process even with APP_ENV=local (a mistyped Railway variable)', () => {
    expect(() => withFlag({ NODE_ENV: 'production', MOBILE_DEV_LOGIN: 'true' })).toThrow(
      /MOBILE_DEV_LOGIN/,
    );
  });
});

describe('MOBILE_PLATFORM_CONNECT (signing in to a platform from the phone, M16 S2)', () => {
  const withFlag = (extra: Record<string, string>) =>
    parseEnv(apiSchema, { ...base, ...extra }, 'api');

  it('is off by default and only the exact word true turns it on', () => {
    expect(withFlag({}).MOBILE_PLATFORM_CONNECT).toBe(false);
    expect(withFlag({ MOBILE_PLATFORM_CONNECT: '' }).MOBILE_PLATFORM_CONNECT).toBe(false);
    expect(withFlag({ MOBILE_PLATFORM_CONNECT: 'false' }).MOBILE_PLATFORM_CONNECT).toBe(false);
    expect(withFlag({ MOBILE_PLATFORM_CONNECT: 'true' }).MOBILE_PLATFORM_CONNECT).toBe(true);
    for (const loose of ['1', 'yes', 'TRUE', 'on']) {
      expect(() => withFlag({ MOBILE_PLATFORM_CONNECT: loose }), loose).toThrow(
        /MOBILE_PLATFORM_CONNECT/,
      );
    }
  });
});
