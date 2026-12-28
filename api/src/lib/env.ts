// The ONLY api module that reads process.env (Biome `noProcessEnv` enforces this).
// Zod-validated; a missing or invalid variable stops the process with a readable message.
// Adding a variable: update api/.env.example, the schema below, and Railway (docs/ENVIRONMENTS.md).
import { z } from 'zod';
import { password } from '../contracts/common.ts';
import { type Keyring, parseKeyring } from './crypto/index.ts';

const shared = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Worker localConcurrency across queues can reach ~15; keep headroom so jobs do not time out acquiring connections.
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(16),
  BOSS_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  RAILWAY_GIT_COMMIT_SHA: z.string().optional(),
});

// Email is optional locally, required on staging/production (invites, codes, alerts).
const email = z.object({
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  ALERT_EMAIL: z.email().optional(),
});

// A sign-in without a password must never be reachable anywhere but a developer's machine: staging, production and
// any NODE_ENV=production process refuse to start with it on (Railway runs NODE_ENV=production).
function requireDevLoginOnlyLocally(
  v: { APP_ENV: string; NODE_ENV: string; MOBILE_DEV_LOGIN: boolean },
  ctx: z.RefinementCtx,
): void {
  if (v.MOBILE_DEV_LOGIN && (v.APP_ENV !== 'local' || v.NODE_ENV === 'production')) {
    ctx.addIssue({
      code: 'custom',
      path: ['MOBILE_DEV_LOGIN'],
      message: 'must be false unless APP_ENV=local and NODE_ENV is not production',
    });
  }
}

function requireEmailOutsideLocal(
  v: { APP_ENV: string } & z.infer<typeof email>,
  ctx: z.RefinementCtx,
): void {
  if (v.APP_ENV === 'local') return;
  for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'ALERT_EMAIL'] as const) {
    if (!v[key])
      ctx.addIssue({ code: 'custom', path: [key], message: `required when APP_ENV=${v.APP_ENV}` });
  }
}

// Token sealing keys (F3a plan §4.1): `<keyId>:<base64 of 32 bytes>`. Required whenever Meta is configured and on every
// environment but local; `..._OLD` is a comma list of retired keys, kept to decrypt rows sealed before a rotation.
const crypto = z.object({
  TOKEN_ENC_KEY: z.string().min(1).optional(),
  TOKEN_ENC_KEYS_OLD: z.string().min(1).optional(),
});

// Meta (F3a plan §4.2). The group is all-or-none and optional on every environment: production may deploy before
// App Review, and then the webhook answers 404 and the connect card shows "Awaiting access". The worker needs the
// app id/secret and the Graph version, not the webhook verify token (only the api answers the handshake).
const metaGroup = z.object({
  META_APP_ID: z
    .string()
    .regex(/^\d{1,32}$/)
    .optional(),
  META_APP_SECRET: z.string().min(10).optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(32).optional(),
});
// Google (F6). Optional on every environment, all-or-none, like Meta: unset means the card says "Awaiting access".
const googleGroup = z.object({
  GOOGLE_CLIENT_ID: z.string().min(10).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(10).optional(),
});
const googleKeys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const;
// TikTok lead forms (F9a). Optional on every environment, all-or-none, api and worker (the worker polls and re-reads leads).
// Unset means the card says "Awaiting access", Connect stays off and the webhook answers 404.
const tiktokGroup = z.object({
  TIKTOK_APP_ID: z.string().min(5).optional(),
  TIKTOK_APP_SECRET: z.string().min(10).optional(),
});
const tiktokKeys = ['TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'] as const;
// LinkedIn and Snapchat lead forms (F9b). Same rules as TikTok: optional everywhere, all-or-none, api and worker (the worker
// polls). Unset means the card says "Awaiting access" and Connect stays off. There is no webhook for either.
const linkedinGroup = z.object({
  LINKEDIN_CLIENT_ID: z.string().min(5).optional(),
  LINKEDIN_CLIENT_SECRET: z.string().min(10).optional(),
});
const linkedinKeys = ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'] as const;
const snapchatGroup = z.object({
  SNAPCHAT_CLIENT_ID: z.string().min(5).optional(),
  SNAPCHAT_CLIENT_SECRET: z.string().min(10).optional(),
});
const snapchatKeys = ['SNAPCHAT_CLIENT_ID', 'SNAPCHAT_CLIENT_SECRET'] as const;
const metaCommon = z.object({
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.0$/)
    .default('v27.0'),
  // `true` until Meta business verification and access verification are done (plan §6.5); anything else is off.
  META_ONBOARDING_LIMITED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

function requireAllOrNone(keys: readonly string[]) {
  return (v: Record<string, unknown>, ctx: z.RefinementCtx): void => {
    const set = keys.filter((k) => v[k] !== undefined);
    if (set.length === 0 || set.length === keys.length) return;
    for (const k of keys) {
      if (v[k] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [k],
          message: `required when ${set.join(', ')} is set`,
        });
      }
    }
  };
}

function requireKeyring(
  v: {
    APP_ENV: string;
    META_APP_SECRET?: string | undefined;
    GOOGLE_CLIENT_SECRET?: string | undefined;
    TIKTOK_APP_SECRET?: string | undefined;
    LINKEDIN_CLIENT_SECRET?: string | undefined;
    SNAPCHAT_CLIENT_SECRET?: string | undefined;
    TOKEN_ENC_KEY?: string | undefined;
    TOKEN_ENC_KEYS_OLD?: string | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (!v.TOKEN_ENC_KEY) {
    const secretSet = (
      [
        ['META_APP_SECRET', v.META_APP_SECRET],
        ['GOOGLE_CLIENT_SECRET', v.GOOGLE_CLIENT_SECRET],
        ['TIKTOK_APP_SECRET', v.TIKTOK_APP_SECRET],
        ['LINKEDIN_CLIENT_SECRET', v.LINKEDIN_CLIENT_SECRET],
        ['SNAPCHAT_CLIENT_SECRET', v.SNAPCHAT_CLIENT_SECRET],
      ] as const
    ).find(([, value]) => value)?.[0];
    if (v.APP_ENV !== 'local' || secretSet) {
      const why = secretSet ? `${secretSet} is set` : `APP_ENV=${v.APP_ENV}`;
      ctx.addIssue({ code: 'custom', path: ['TOKEN_ENC_KEY'], message: `required when ${why}` });
    }
    return;
  }
  try {
    parseKeyring(v.TOKEN_ENC_KEY, v.TOKEN_ENC_KEYS_OLD);
  } catch (e) {
    // The message names the rule, never a key.
    ctx.addIssue({
      code: 'custom',
      path: ['TOKEN_ENC_KEY'],
      message: `${(e as Error).message} (format <id>:<base64 32 bytes>; ids unique across TOKEN_ENC_KEYS_OLD)`,
    });
  }
}

const apiMetaKeys = ['META_APP_ID', 'META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN'] as const;
const workerMetaKeys = ['META_APP_ID', 'META_APP_SECRET'] as const;

export const apiSchema = shared
  .extend(email.shape)
  .extend(crypto.shape)
  .extend(metaGroup.shape)
  .extend(googleGroup.shape)
  .extend(tiktokGroup.shape)
  .extend(linkedinGroup.shape)
  .extend(snapchatGroup.shape)
  .extend(metaCommon.shape)
  .extend({
    PORT: z.coerce.number().int().positive().default(4000),
    APP_URL: z.url(), // web app URL, used in email links and CORS-free redirects
    // Shared secret between web and api: every non-public route requires it (x-internal-token).
    INTERNAL_API_TOKEN: z.string().min(32),
    // Public URL of this api, for OAuth redirect URIs (F5/F6): <it>/oauth/<platform>/callback. Local default: http://localhost:PORT.
    API_PUBLIC_URL: z.url().optional(),
    // Lead Ads Login for Business configuration (F5 B9). Api only, and not part of the all-or-none Meta group:
    // unset keeps the classic scope dialog. Public, like an app id.
    META_LEAD_CONFIG_ID: z
      .string()
      .regex(/^\d{1,32}$/)
      .optional(),
    // Development only (M2): lets the phone app sign in as a seeded user without a password. Off unless exactly 'true'.
    MOBILE_DEV_LOGIN: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // M16 S2, M20: signing in to a platform from the phone app. Off unless exactly 'true'; switched on only after the
    // verified links have passed on real phones (M20 S0). Off: the phone routes refuse to start and to finish a sign-in.
    MOBILE_PLATFORM_CONNECT: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // Support ticket emails (R19) are paused: only `true` sends them. A developer setting; no screen shows it.
    TICKET_EMAILS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  })
  .superRefine(requireDevLoginOnlyLocally)
  .superRefine(requireEmailOutsideLocal)
  .superRefine(requireAllOrNone(apiMetaKeys))
  .superRefine(requireAllOrNone(googleKeys))
  .superRefine(requireAllOrNone(tiktokKeys))
  .superRefine(requireAllOrNone(linkedinKeys))
  .superRefine(requireAllOrNone(snapchatKeys))
  .superRefine(requireKeyring);

export const workerSchema = shared
  .extend(email.shape)
  .extend(crypto.shape)
  .extend(metaGroup.omit({ META_WEBHOOK_VERIFY_TOKEN: true }).shape)
  .extend({ META_GRAPH_VERSION: metaCommon.shape.META_GRAPH_VERSION })
  .extend({ APP_URL: z.url().optional() }) // reminder emails link to the web app; the task.reminder job fails loudly without it
  .extend(googleGroup.shape)
  .extend(tiktokGroup.shape)
  .extend(linkedinGroup.shape)
  .extend(snapchatGroup.shape)
  .superRefine(requireEmailOutsideLocal)
  .superRefine(requireAllOrNone(workerMetaKeys))
  .superRefine(requireAllOrNone(googleKeys))
  .superRefine(requireAllOrNone(tiktokKeys))
  .superRefine(requireAllOrNone(linkedinKeys))
  .superRefine(requireAllOrNone(snapchatKeys))
  .superRefine(requireKeyring);

// Meta Conversions API test events (F11a). Honoured on staging only: the sender ignores it everywhere else.
export const conversionEnvSchema = shared.pick({ APP_ENV: true }).extend({
  META_CAPI_TEST_EVENT_CODE: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
});

export const dbSchema = shared.pick({
  DATABASE_URL: true,
  DB_POOL_MAX: true,
  BOSS_POOL_MAX: true,
});

// What the Meta integration and token sealing need; the api and the worker both read these variables.
export const integrationEnvSchema = shared
  .pick({ APP_ENV: true })
  .extend(crypto.shape)
  .extend(metaGroup.shape)
  .extend(metaCommon.shape)
  .extend(googleGroup.shape)
  .extend(tiktokGroup.shape)
  .extend(linkedinGroup.shape)
  .extend(snapchatGroup.shape)
  .superRefine(requireAllOrNone(workerMetaKeys))
  .superRefine(requireAllOrNone(googleKeys))
  .superRefine(requireAllOrNone(tiktokKeys))
  .superRefine(requireAllOrNone(linkedinKeys))
  .superRefine(requireAllOrNone(snapchatKeys))
  .superRefine(requireKeyring);

// What lib/email needs; the api and the worker both send mail.
export const emailEnvSchema = shared
  .pick({ APP_ENV: true })
  .extend(email.shape)
  .extend({ APP_URL: z.url().optional() }) // the hosted lockup in email headers; the api always has it, the worker usually
  .superRefine(requireEmailOutsideLocal);

// `pnpm db:seed` only (F4a S5): the shared dev password of every seeded user. Same rules as a real password.
// Local/staging only; never set in production, and the api and worker never read it.
export const seedSchema = shared.pick({ APP_ENV: true }).extend({ SEED_PASSWORD: password });

export const testSchema = z.object({
  TEST_DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .refine((u) => new URL(u).pathname.endsWith('_test'), 'database name must end with _test'),
});

export type ApiEnv = z.infer<typeof apiSchema>;
export type WorkerEnv = z.infer<typeof workerSchema>;

/** Pure parser (used by tests). Throws one readable error listing every bad variable. */
export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
  label: string,
): z.infer<S> {
  // `KEY=` in an env file means "not set".
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ''),
  );
  const res = schema.safeParse(cleaned);
  if (res.success) return res.data;
  const lines = res.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
  throw new Error(
    `Invalid ${label} environment:\n${lines.join('\n')}\nSee api/.env.example and docs/ENVIRONMENTS.md.`,
  );
}

const cache = new Map<string, unknown>();
function cached<T>(key: string, load: () => T): T {
  if (!cache.has(key)) cache.set(key, load());
  return cache.get(key) as T;
}

export const getApiEnv = (): ApiEnv => cached('api', () => parseEnv(apiSchema, process.env, 'api'));
export const getWorkerEnv = (): WorkerEnv =>
  cached('worker', () => parseEnv(workerSchema, process.env, 'worker'));
export const getDbEnv = (): z.infer<typeof dbSchema> =>
  cached('db', () => parseEnv(dbSchema, process.env, 'database'));
export const getEmailEnv = (): z.infer<typeof emailEnvSchema> =>
  cached('email', () => parseEnv(emailEnvSchema, process.env, 'email'));

/** Meta settings, or null when the feature is off (webhook 404, connect not ready). Both apps use the same shape. */
export type MetaEnv = {
  appId: string;
  appSecret: string;
  graphVersion: string;
  /** api only; the worker never answers the handshake. */
  webhookVerifyToken?: string;
  /** Lead Ads Login for Business configuration. Unset: the classic scope dialog. */
  leadConfigId?: string;
  limited: boolean;
};
export function metaEnvOf(
  e: Pick<ApiEnv, 'META_APP_ID' | 'META_APP_SECRET' | 'META_GRAPH_VERSION'> &
    Partial<
      Pick<ApiEnv, 'META_WEBHOOK_VERIFY_TOKEN' | 'META_ONBOARDING_LIMITED' | 'META_LEAD_CONFIG_ID'>
    >,
): MetaEnv | null {
  if (!e.META_APP_ID || !e.META_APP_SECRET) return null;
  return {
    appId: e.META_APP_ID,
    appSecret: e.META_APP_SECRET,
    graphVersion: e.META_GRAPH_VERSION,
    ...(e.META_WEBHOOK_VERIFY_TOKEN ? { webhookVerifyToken: e.META_WEBHOOK_VERIFY_TOKEN } : {}),
    ...(e.META_LEAD_CONFIG_ID ? { leadConfigId: e.META_LEAD_CONFIG_ID } : {}),
    limited: e.META_ONBOARDING_LIMITED ?? false,
  };
}
const getIntegrationEnv = () =>
  cached('integration', () => parseEnv(integrationEnvSchema, process.env, 'integration'));
export const getMetaEnv = (): MetaEnv | null => metaEnvOf(getIntegrationEnv());

/** Token sealing keyring, or null when no key is set (only possible on local without Meta). Parsed once. */
export const getCryptoEnv = (): Keyring | null =>
  cached('keyring', () => {
    const e = getIntegrationEnv();
    return e.TOKEN_ENC_KEY ? parseKeyring(e.TOKEN_ENC_KEY, e.TOKEN_ENC_KEYS_OLD) : null;
  });

/** The test event code to send: only on staging, never on production or local. */
export const capiTestCodeOf = (e: z.infer<typeof conversionEnvSchema>): string | undefined =>
  e.APP_ENV === 'staging' ? e.META_CAPI_TEST_EVENT_CODE : undefined;
export const getCapiTestEventCode = (): string | undefined =>
  cached('conversion', () =>
    capiTestCodeOf(parseEnv(conversionEnvSchema, process.env, 'conversion')),
  );

export const getSeedEnv = (): z.infer<typeof seedSchema> =>
  cached('seed', () => parseEnv(seedSchema, process.env, 'seed'));
export const getTestDbUrl = (): string =>
  cached('test', () => parseEnv(testSchema, process.env, 'test').TEST_DATABASE_URL);

/**
 * F12 is off in the api and the worker: no round-robin, no rules, no no-reply or unreviewed timers.
 * The settings page is hidden separately. Vitest sets VITEST, so the engine tests still run.
 * Return true here to turn it back on.
 */
export function automationEnabled(vitest: string | undefined = process.env.VITEST): boolean {
  return vitest === 'true';
}

/** Google OAuth client (F6), or null when the feature is off (Connect stays disabled, "Awaiting access"). */
export type GoogleEnv = { clientId: string; clientSecret: string };
export const googleEnvOf = (
  e: Partial<Pick<ApiEnv, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>>,
): GoogleEnv | null =>
  e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
    ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
    : null;
export const getGoogleEnv = (): GoogleEnv | null => googleEnvOf(getIntegrationEnv());

/** TikTok app (F9a), or null when the feature is off (Connect stays disabled, "Awaiting access"). */
export type TiktokEnv = { appId: string; appSecret: string };
export const tiktokEnvOf = (
  e: Partial<Pick<ApiEnv, 'TIKTOK_APP_ID' | 'TIKTOK_APP_SECRET'>>,
): TiktokEnv | null =>
  e.TIKTOK_APP_ID && e.TIKTOK_APP_SECRET
    ? { appId: e.TIKTOK_APP_ID, appSecret: e.TIKTOK_APP_SECRET }
    : null;
export const getTiktokEnv = (): TiktokEnv | null => tiktokEnvOf(getIntegrationEnv());

/** LinkedIn app (F9b), or null when the feature is off (Connect stays disabled, "Awaiting access"). */
export type LinkedinEnv = { clientId: string; clientSecret: string };
export const linkedinEnvOf = (
  e: Partial<Pick<ApiEnv, 'LINKEDIN_CLIENT_ID' | 'LINKEDIN_CLIENT_SECRET'>>,
): LinkedinEnv | null =>
  e.LINKEDIN_CLIENT_ID && e.LINKEDIN_CLIENT_SECRET
    ? { clientId: e.LINKEDIN_CLIENT_ID, clientSecret: e.LINKEDIN_CLIENT_SECRET }
    : null;
export const getLinkedinEnv = (): LinkedinEnv | null => linkedinEnvOf(getIntegrationEnv());

/** Snapchat app (F9b), or null when the feature is off. */
export type SnapchatEnv = { clientId: string; clientSecret: string };
export const snapchatEnvOf = (
  e: Partial<Pick<ApiEnv, 'SNAPCHAT_CLIENT_ID' | 'SNAPCHAT_CLIENT_SECRET'>>,
): SnapchatEnv | null =>
  e.SNAPCHAT_CLIENT_ID && e.SNAPCHAT_CLIENT_SECRET
    ? { clientId: e.SNAPCHAT_CLIENT_ID, clientSecret: e.SNAPCHAT_CLIENT_SECRET }
    : null;
export const getSnapchatEnv = (): SnapchatEnv | null => snapchatEnvOf(getIntegrationEnv());
