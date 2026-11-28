import { z } from 'zod';
import type { GoogleEnv } from '../../../lib/env.ts';

// Google OAuth over `fetch` (F6). One grant: identity (to name the account) plus the Data Manager scope F11b uses to
// send conversions back, so the client consents once. Errors carry nothing about the request or the response body.

export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/datamanager'] as const;

/** `unavailable`: timeout, network, 5xx. `revoked`: the grant is gone (`invalid_grant`). `rejected`: any other refusal. */
export class GoogleError extends Error {
  readonly kind: 'unavailable' | 'revoked' | 'rejected';
  constructor(kind: GoogleError['kind']) {
    super(`google request failed (${kind})`);
    this.name = 'GoogleError';
    this.kind = kind;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
let doFetch: Fetch = (input, init) => fetch(input, init);
/** Tests stub the network with recorded-shape fixtures; `undefined` restores the real `fetch`. */
export function setGoogleFetch(f: Fetch | undefined): void {
  doFetch = f ?? ((input, init) => fetch(input, init));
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
  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GoogleError('unavailable');
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const e = z.object({ error: z.string() }).safeParse(json);
    if (res.status >= 500) throw new GoogleError('unavailable');
    throw new GoogleError(e.success && e.data.error === 'invalid_grant' ? 'revoked' : 'rejected');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new GoogleError('unavailable');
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

const refreshResponse = z.object({ access_token: z.string().min(1) });
/** Proves the grant still works (health) and gives an access token. `revoked` when the person removed the access. */
export async function refreshAccessToken(g: GoogleEnv, refreshToken: string): Promise<string> {
  const out = await post(refreshResponse, 'https://oauth2.googleapis.com/token', {
    client_id: g.clientId,
    client_secret: g.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  return out.access_token;
}

const userinfo = z.object({ email: z.string().min(3) });
/** The Google account's email, to label the connection. */
export async function accountEmail(accessToken: string): Promise<string> {
  let res: Response;
  try {
    res = await doFetch('https://openidconnect.googleapis.com/v1/userinfo', {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GoogleError('unavailable');
  }
  if (!res.ok) throw new GoogleError(res.status >= 500 ? 'unavailable' : 'rejected');
  const parsed = userinfo.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) throw new GoogleError('unavailable');
  return parsed.data.email;
}
