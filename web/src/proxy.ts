// Next.js 16 "proxy" (formerly middleware): per-request CSP nonce, the session-cookie guard and locale routing for
// every page; /api is excluded. The guard only checks that a cookie exists (cheap, no api call): the page itself
// resolves it with the api (requireSession), which is the real check.
import { NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { LOCALE_IN_URL } from './lib/constants.ts';
import { getWebEnv } from './lib/env.ts';
import { withLocale } from './lib/i18n/paths.ts';
import { routing } from './lib/i18n/routing.ts';
import { buildCsp, classifyPath, isMetaPath, sessionCookieName } from './lib/security.ts';

const intl = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  const env = getWebEnv();
  const { locale, kind } = classifyPath(request.nextUrl.pathname, routing.locales);

  // Old prefixed links (bookmarks, invite and reset emails already sent) keep working; /ar and /fr are not
  // locales any more, so they fall through to 404 — which is what single-language mode means.
  if (!LOCALE_IN_URL) {
    const [first, ...rest] = request.nextUrl.pathname.split('/').filter(Boolean);
    if (first === routing.defaultLocale) {
      const target = request.nextUrl.clone();
      target.pathname = `/${rest.join('/')}`;
      const redir = NextResponse.redirect(target, 308);
      redir.headers.set('cache-control', 'private, no-store');
      redir.headers.set('referrer-policy', 'no-referrer');
      return redir;
    }
  }

  if (kind === 'protected' && !request.cookies.has(sessionCookieName(env.APP_ENV))) {
    const target = request.nextUrl.clone();
    target.pathname = withLocale('/login', locale ?? routing.defaultLocale);
    target.search = '';
    const redir = NextResponse.redirect(target);
    redir.headers.set('cache-control', 'private, no-store');
    redir.headers.set('referrer-policy', 'no-referrer');
    return redir;
  }

  // Next reads the nonce from the CSP on the REQUEST and stamps its own scripts with it.
  const nonce = btoa(crypto.randomUUID());
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
  // The Facebook SDK (WhatsApp connect) is allowed on the integrations page only.
  const csp = buildCsp(nonce, env.NODE_ENV === 'development', {
    meta: isMetaPath(request.nextUrl.pathname, routing.locales),
  });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('x-request-id', requestId);
  headers.set('content-security-policy', csp);

  const response = intl(new NextRequest(request, { headers }));
  response.headers.set('x-request-id', requestId);
  response.headers.set('content-security-policy', csp);
  // Auth pages carry tokens in their path: never send them on as a referrer.
  response.headers.set(
    'referrer-policy',
    kind === 'auth' ? 'no-referrer' : 'strict-origin-when-cross-origin',
  );
  // Authenticated, auth and root pages must never be stored in shared or browser caches (F15e S2 / F15g-22).
  if (kind === 'protected' || kind === 'auth' || request.nextUrl.pathname === '/') {
    response.headers.set('cache-control', 'private, no-store');
  }
  return response;
}

export const config = {
  // `[.]`, not an escaped dot: the build reads this string statically and dropped the backslash from `\\.`, which made
  // the pattern exclude every path and silently turned the proxy off for all pages except `/`.
  matcher: ['/((?!api|_next|_vercel|.*[.]).*)'],
};
