import { randomUUID } from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { getWebEnv } from '../../../../lib/env.ts';
import { readCapped } from '../../../../lib/read-capped.ts';
import { clientIp } from '../../../../lib/security.ts';

// Public form intake (F7). Always 204: a rejected post is indistinguishable from an accepted one.
// No session and no same-origin check — the customer's site posts here. The api matches Origin
// against the saved allowlist. This process has no error_log table, so a failed forward is one
// JSON line with the route name only (no key, no body, no answers).
export const dynamic = 'force-dynamic';

const MAX = 32 * 1024;
const KEY = /^[A-Za-z0-9_-]{20,80}$/;
const ORIGIN = /^https?:\/\/[^\s/?#]+$/;

function cors(origin: string | null): Headers {
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (origin && ORIGIN.test(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'POST, OPTIONS');
    headers.set('access-control-allow-headers', 'content-type');
    headers.set('access-control-max-age', '600');
    headers.set('vary', 'origin');
  }
  return headers;
}

function quiet(origin: string | null): NextResponse {
  return new NextResponse(null, { status: 204, headers: cors(origin) });
}

export function OPTIONS(request: NextRequest): NextResponse {
  return quiet(request.headers.get('origin'));
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ key: string }> },
): Promise<NextResponse> {
  const origin = request.headers.get('origin');
  const { key } = await context.params;
  if (!KEY.test(key)) return quiet(origin);
  const capped = await readCapped(request, MAX);
  if (!capped.ok || capped.text.length === 0) return quiet(origin);
  const raw = capped.text;

  const env = getWebEnv();
  const ip = clientIp(request.headers);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-internal-token': env.INTERNAL_API_TOKEN,
    'x-request-id': request.headers.get('x-request-id') ?? randomUUID(),
  };
  if (ip) headers['x-client-ip'] = ip;
  if (origin) headers.origin = origin;

  try {
    const res = await fetch(new URL(`/forms/${encodeURIComponent(key)}`, env.API_URL), {
      method: 'POST',
      headers,
      body: raw,
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status >= 500) {
      console.error(JSON.stringify({ level: 'error', service: 'web', route: 'forms' }));
    }
  } catch {
    console.error(JSON.stringify({ level: 'error', service: 'web', route: 'forms' }));
  }
  return quiet(origin);
}
