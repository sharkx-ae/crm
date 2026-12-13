import { z } from 'zod';
import type { GoogleEnv } from '../../../lib/env.ts';
import {
  getCircuitBreaker,
  MAX_RESPONSE_BYTES,
  parseRetryAfterSec,
  readBoundedText,
} from '../_shared/http.ts';

// Google OAuth over `fetch` (F6). One grant: identity (to name the account) plus the Data Manager scope F11b uses to
// send conversions back, so the client consents once. Errors carry nothing about the request or the response body.

export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/datamanager'] as const;

/** `unavailable`: timeout, network, 5xx. `revoked`: the grant is gone (`invalid_grant`). `rejected`: any other refusal. */
export class GoogleError extends Error {
  readonly kind: 'unavailable' | 'revoked' | 'rejected';
  readonly retryAfterSec: number | null;
  constructor(kind: GoogleError['kind'], retryAfterSec: number | null = null) {
    super(`google request failed (${kind})`);
    this.name = 'GoogleError';
    this.kind = kind;
    this.retryAfterSec = retryAfterSec;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
let doFetch: Fetch = (input, init) => fetch(input, init);
/** Tests stub the network with recorded-shape fixtures; `undefined` restores the real `fetch`. */
export function setGoogleFetch(f: Fetch | undefined): void {
  doFetch = f ?? ((input, init) => fetch(input, init));
  getCircuitBreaker('google').reset();
}

const TIMEOUT_MS = 10_000;

export function authUrl(g: GoogleEnv, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: g.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline', // a refresh token
    prompt: 'consent', // ... every time, so a reconnect always returns a fresh one
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

async function post<T extends z.ZodType>(
  schema: T,
  url: string,
  body: Record<string, string>,
): Promise<z.infer<T>> {
  const breaker = getCircuitBreaker('google');
  if (!breaker.allow()) throw new GoogleError('unavailable', 30);
  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    breaker.recordFailure();
    throw new GoogleError('unavailable');
  }
  let json: unknown;
  try {
    const text = await readBoundedText(res, MAX_RESPONSE_BYTES);
    json = text === '' ? undefined : JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const retryAfterSec =
      res.status === 429 || res.status === 503 ? parseRetryAfterSec(res.headers) : null;
    const e = z.object({ error: z.string() }).safeParse(json);
    if (res.status >= 500) {
      breaker.recordFailure();
      throw new GoogleError('unavailable', retryAfterSec);
    }
    breaker.recordSuccess();
    throw new GoogleError(
      e.success && e.data.error === 'invalid_grant' ? 'revoked' : 'rejected',
      retryAfterSec,
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    breaker.recordFailure();
    throw new GoogleError('unavailable');
  }
  breaker.recordSuccess();
  return parsed.data;
}

const exchangeResponse = z.object({
  refresh_token: z.string().min(1).optional(),
  access_token: z.string().min(1),
});

/** code → refresh token + a first access token. A response without a refresh token is a refusal (consent was reused). */
export async function exchangeCode(
  g: GoogleEnv,
  code: string,
  redirectUri: string,
): Promise<{ refreshToken: string; accessToken: string }> {
  const out = await post(exchangeResponse, 'https://oauth2.googleapis.com/token', {
    client_id: g.clientId,
    client_secret: g.clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  if (!out.refresh_token) throw new GoogleError('rejected');
  return { refreshToken: out.refresh_token, accessToken: out.access_token };
}

const refreshResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
});
const DEFAULT_GOOGLE_TOKEN_TTL_SEC = 3600;

/** Refreshes the grant and returns both the short-lived access token and its computed expiry timestamp. */
export async function refreshAccessTokenInfo(
  g: GoogleEnv,
  refreshToken: string,
  now: Date = new Date(),
): Promise<{ accessToken: string; expiresAt: Date }> {
  const out = await post(refreshResponse, 'https://oauth2.googleapis.com/token', {
    client_id: g.clientId,
    client_secret: g.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const ttlSec = out.expires_in ?? DEFAULT_GOOGLE_TOKEN_TTL_SEC;
  return {
    accessToken: out.access_token,
    expiresAt: new Date(now.getTime() + ttlSec * 1000),
  };
}

/**
 * `POST https://oauth2.googleapis.com/revoke` (OpenID Connect revocation endpoint). An empty HTTP 200 is success.
 * The body is not kept: a failure carries only a kind, never the token.
 */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const breaker = getCircuitBreaker('google');
  if (!breaker.allow()) throw new GoogleError('unavailable', 30);
  let res: Response;
  try {
    res = await doFetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }).toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    breaker.recordFailure();
    throw new GoogleError('unavailable');
  }
  await readBoundedText(res, MAX_RESPONSE_BYTES).catch(() => undefined);
  if (!res.ok) {
    if (res.status >= 500) breaker.recordFailure();
    else breaker.recordSuccess();
    throw new GoogleError(res.status >= 500 ? 'unavailable' : 'rejected');
  }
  breaker.recordSuccess();
}

/** Proves the grant still works (health) and gives an access token. `revoked` when the person removed the access. */
export async function refreshAccessToken(g: GoogleEnv, refreshToken: string): Promise<string> {
  const { accessToken } = await refreshAccessTokenInfo(g, refreshToken);
  return accessToken;
}

const userinfo = z.object({ email: z.string().min(3) });
/** The Google account's email, to label the connection. */
export async function accountEmail(accessToken: string): Promise<string> {
  const breaker = getCircuitBreaker('google');
  for (let attempt = 0; attempt <= 1; attempt++) {
    if (!breaker.allow()) throw new GoogleError('unavailable', 30);
    let res: Response;
    try {
      res = await doFetch('https://openidconnect.googleapis.com/v1/userinfo', {
        method: 'GET',
        headers: { authorization: `Bearer ${accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      breaker.recordFailure();
      if (attempt < 1) {
        await new Promise<void>((r) => setTimeout(r, 150 + Math.floor(Math.random() * 150)));
        continue;
      }
      throw new GoogleError('unavailable');
    }
    let json: unknown;
    try {
      const text = await readBoundedText(res, MAX_RESPONSE_BYTES);
      json = text === '' ? undefined : JSON.parse(text);
    } catch {
      json = undefined;
    }
    if (!res.ok) {
      const retryAfterSec =
        res.status === 429 || res.status === 503 ? parseRetryAfterSec(res.headers) : null;
      if (res.status >= 500) {
        breaker.recordFailure();
        if (attempt < 1) {
          await new Promise<void>((r) => setTimeout(r, 150 + Math.floor(Math.random() * 150)));
          continue;
        }
        throw new GoogleError('unavailable', retryAfterSec);
      }
      breaker.recordSuccess();
      throw new GoogleError('rejected', retryAfterSec);
    }
    const parsed = userinfo.safeParse(json);
    if (!parsed.success) {
      breaker.recordFailure();
      throw new GoogleError('unavailable');
    }
    breaker.recordSuccess();
    return parsed.data.email;
  }
  throw new GoogleError('unavailable');
}
