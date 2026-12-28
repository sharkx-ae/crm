import { createHash } from 'node:crypto';
import ar from '../../../../../../messages/ar/common.json';
import en from '../../../../../../messages/en/common.json';
import fr from '../../../../../../messages/fr/common.json';
import { oauthPlatform } from '../../../../../lib/oauth-cookie.ts';

// M20 S2: the fallback of the verified link, seen only when the phone app did not take it. It says so and nothing more:
// no api call, no sign-in completed, no redirect to yancrm://, and nothing from the request is read or shown. The one
// script takes the code and state out of the address bar. `proxy.ts` skips /api, so the headers are set here. All three
// languages are on the page: it has no session or locale to choose by.
export const dynamic = 'force-dynamic';

const SCRIPT = "history.replaceState(null,'',location.pathname);";
// The dark theme's role colours (brand tokens): this page has no stylesheet of the app.
const STYLE = [
  'html{color-scheme:dark}',
  'body{margin:0;background:#07081F;color:#FFFEFF;font:400 1rem/1.6 Manrope,system-ui,sans-serif}',
  'main{max-width:30rem;margin:0 auto;padding:2rem 1rem}',
  'h1{font:600 1.25rem/1.35 Sora,system-ui,sans-serif;margin:0 0 .5rem}',
  'h2{font:600 1.125rem/1.4 Sora,system-ui,sans-serif;margin:0 0 .5rem}',
  'section{background:#16172C;border:1px solid #2F3044;border-radius:20px;padding:1.25rem;margin-top:1rem;overflow-wrap:anywhere}',
  'p{margin:0 0 .75rem}p:last-child{margin:0}',
  'a{color:#A07CF8}a:focus-visible{outline:3px solid #F287B7;outline-offset:2px}',
  'footer{color:#A3A5CC;margin-top:1.5rem;font-size:.875rem}',
].join('');

const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const CSP = [
  "default-src 'none'",
  `script-src ${sha(SCRIPT)}`,
  `style-src ${sha(STYLE)}`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const escaped = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const block = (lang: string, dir: 'ltr' | 'rtl', words: typeof en.oauthApp, heading: 'h1' | 'h2') =>
  `<section lang="${lang}" dir="${dir}"><${heading}>${escaped(words.title)}</${heading}><p>${escaped(words.body)}</p><p><a href="/">${escaped(words.open)}</a></p></section>`;

// Built once, from our own catalogs only: nothing a visitor sends is ever part of it.
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>YAN CRM</title><style>${STYLE}</style></head>
<body><main>${block('en', 'ltr', en.oauthApp, 'h1')}${block('ar', 'rtl', ar.oauthApp, 'h2')}${block('fr', 'ltr', fr.oauthApp, 'h2')}<footer>Powered by SHARKX</footer></main><script>${SCRIPT}</script></body></html>`;

const PRIVATE = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' };

export async function GET(
  _request: Request,
  context: { params: Promise<{ platform: string }> },
): Promise<Response> {
  if (!oauthPlatform((await context.params).platform)) {
    return new Response(null, { status: 404, headers: PRIVATE });
  }
  return new Response(PAGE, {
    headers: {
      ...PRIVATE,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': CSP,
    },
  });
}
