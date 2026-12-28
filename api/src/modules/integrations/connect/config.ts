import { type Keyring, parseKeyring } from '../../../lib/crypto/index.ts';
import {
  type ApiEnv,
  type GoogleEnv,
  googleEnvOf,
  type LinkedinEnv,
  linkedinEnvOf,
  type MetaEnv,
  metaEnvOf,
  type SnapchatEnv,
  snapchatEnvOf,
  type TiktokEnv,
  tiktokEnvOf,
} from '../../../lib/env.ts';
import type { Configured, OauthPlatform } from '../_shared/adapter.ts';

/** What the lead adapters (Meta, Google, TikTok) need from the environment. A null part means that feature is off. */
export type ConnectConfig = {
  meta: MetaEnv | null;
  google: GoogleEnv | null;
  /** F9a. Optional so a config built before TikTok existed still type-checks; absent means off, like null. */
  tiktok?: TiktokEnv | null;
  /** F9b. Optional for the same reason as tiktok. */
  linkedin?: LinkedinEnv | null;
  snapchat?: SnapchatEnv | null;
  ring: Keyring | null;
  /** Signs OAuth state. */
  stateSecret: string;
  /** This api's public URL: redirect URIs and the Google webhook URL are built from it. */
  apiUrl: string;
  /** The web app: where the person lands after the OAuth round trip. */
  appUrl: string;
  /** Set by the phone's routes alone (M16 S2): the state they sign and accept is a phone's. Absent = the web. */
  stateChannel?: 'mobile';
};

export function connectConfigOf(env: ApiEnv): ConnectConfig {
  return {
    meta: metaEnvOf(env),
    google: googleEnvOf(env),
    tiktok: tiktokEnvOf(env),
    linkedin: linkedinEnvOf(env),
    snapchat: snapchatEnvOf(env),
    ring: env.TOKEN_ENC_KEY ? parseKeyring(env.TOKEN_ENC_KEY, env.TOKEN_ENC_KEYS_OLD) : null,
    stateSecret: env.INTERNAL_API_TOKEN,
    apiUrl: (env.API_PUBLIC_URL ?? `http://localhost:${env.PORT}`).replace(/\/$/, ''),
    appUrl: env.APP_URL.replace(/\/$/, ''),
  };
}

/** Which connectors this deployment can start (the platform's keys and the token key ring are set). One reading for the web and the phone. */
export function configuredOf(cfg: ConnectConfig): Configured {
  return {
    meta: !!cfg.meta && !!cfg.ring,
    google: !!cfg.google && !!cfg.ring,
    tiktok: !!cfg.tiktok && !!cfg.ring,
    linkedin: !!cfg.linkedin && !!cfg.ring,
    snapchat: !!cfg.snapchat && !!cfg.ring,
  };
}

/** The platform sends the browser back to the web app (a route that checks the browser's own cookie and session). */
export const redirectUriOf = (cfg: ConnectConfig, platform: OauthPlatform): string =>
  `${cfg.appUrl}/api/oauth/${platform}/callback`;

/** What the OAuth callback tells the web app: where to land and why a connect failed. */
export type CallbackResult = {
  projectId: string | null;
  connected: boolean;
  reason: string | null;
};
export const callbackOk = (projectId: string): CallbackResult => ({
  projectId,
  connected: true,
  reason: null,
});
export const callbackFail = (projectId: string | null, reason: string): CallbackResult => ({
  projectId,
  connected: false,
  reason,
});

/** Failure reasons shown in plain words (`integrations.reason.<reason>`); the same set for every platform. */
export type ConnectReason =
  | 'not_configured'
  | 'denied'
  | 'code_expired'
  | 'page_role_missing'
  | 'no_pages'
  | 'subscribe_failed'
  | 'form_taken'
  | 'graph_unavailable'
  | 'signin_expired'
  | 'page_access_lost'
  | 'invalid_customer'
  | 'google_unavailable'
  | 'advertiser_missing'
  | 'tiktok_unavailable'
  | 'leads_permission_missing'
  | 'linkedin_account_missing'
  | 'linkedin_permission_missing'
  | 'linkedin_unavailable'
  | 'snapchat_org_admin_missing'
  | 'snapchat_unavailable'
  | 'snapchat_webhook_taken';
