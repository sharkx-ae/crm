import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { cache } from 'react';
import { type Me, meResponse } from '../contracts/auth.ts';
import { apiCall } from './api/client.ts';
import { ApiError } from './api/error.ts';
import { getWebEnv } from './env.ts';
import { withLocale } from './i18n/paths.ts';
import { deviceCookieName, sessionCookieName } from './security.ts';

// The browser holds one opaque cookie; everything about the user comes from the api (GET /me).
// Cookies are set and cleared only here, from Server Actions, never by the api.

export const getSessionCookieName = (): string => sessionCookieName(getWebEnv().APP_ENV);

/**
 * Staff land on the clients list, a client user on its own overview (F1c landing rule).
 * Pure, so web and tests share it.
 */
export function landingPath(me: Pick<Me, 'role' | 'projectIds'>, locale: string): string {
  if (me.role === 'client') {
    const projectId = me.projectIds[0];
    return projectId
      ? withLocale(`/p/${projectId}/overview`, locale)
      : withLocale(`/login`, locale);
  }
  return withLocale(`/clients`, locale);
}

/**
 * The signed-in user for THIS request, or null. React `cache()` only dedupes inside one request;
 * it is not a data cache, so nothing about a user is kept between requests.
 */
export const getSession = cache(async (): Promise<Me | null> => {
  const token = (await cookies()).get(getSessionCookieName())?.value;
  if (!token) return null;
  try {
    return await apiCall(meResponse, '/me');
  } catch (err) {
    if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') return null; // expired, revoked, disabled
    throw err;
  }
});

/** For pages and layouts: sends visitors to `/login`, or to `/code` when only the password step is done. */
export async function requireSession(opts: { allowPending?: boolean } = {}): Promise<Me> {
  const me = await getSession();
  const locale = await getLocale();
  if (!me) redirect(withLocale(`/login`, locale));
  if (me.stage === 'pending_2fa' && !opts.allowPending) redirect(withLocale(`/code`, locale));
  return me;
}

/** Max-Age follows the api's expiry: 15 minutes while pending, then the remaining absolute lifetime. */
export async function setSessionCookie(token: string, expiresAt: string | Date): Promise<void> {
  const maxAge = Math.max(1, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  (await cookies()).set(getSessionCookieName(), token, {
    httpOnly: true,
    secure: getWebEnv().APP_ENV !== 'local',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

/** The trusted-device cookie: set when the person ticks the box, refreshed (new Max-Age) on each trusted sign-in. */
export async function setDeviceCookie(token: string, expiresAt: string | Date): Promise<void> {
  const maxAge = Math.max(1, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  (await cookies()).set(deviceCookieName(getWebEnv().APP_ENV), token, {
    httpOnly: true,
    secure: getWebEnv().APP_ENV !== 'local',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

export async function getDeviceToken(): Promise<string | undefined> {
  return (await cookies()).get(deviceCookieName(getWebEnv().APP_ENV))?.value;
}

export async function clearDeviceCookie(): Promise<void> {
  (await cookies()).delete(deviceCookieName(getWebEnv().APP_ENV));
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(getSessionCookieName());
}
