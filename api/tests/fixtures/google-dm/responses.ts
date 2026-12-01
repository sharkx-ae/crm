// HAND-BUILT (see README.md). One answer per fetch call; the last answer repeats.
export type Answer = { status: number; body: unknown } | { throws: 'timeout' | 'network' };

const err = (code: number, status: string, message = 'fake message') => ({
  status: code,
  body: { error: { code, status, message } },
});

export const dm = {
  success: { status: 200, body: { requestId: 'fake-request-id-0001' } },
  noRequestId: { status: 200, body: {} },
  badArgument: err(400, 'INVALID_ARGUMENT'),
  noConversionAction: {
    status: 400,
    body: {
      error: {
        code: 400,
        status: 'INVALID_ARGUMENT',
        message: 'fake',
        details: [{ reason: 'INVALID_CONVERSION_ACTION', domain: 'fake' }],
      },
    },
  },
  unauthenticated: err(401, 'UNAUTHENTICATED'),
  forbidden: err(403, 'PERMISSION_DENIED'),
  tooMany: err(429, 'RESOURCE_EXHAUSTED'),
  serverError: err(500, 'INTERNAL'),
  unavailable: err(503, 'UNAVAILABLE'),
  timeout: { throws: 'timeout' },
  network: { throws: 'network' },
} satisfies Record<string, Answer>;

/** The token endpoint (refresh grant). */
export const oauth = {
  ok: {
    status: 200,
    body: { access_token: 'ya29.FAKE-access-token-0123456789', expires_in: 3599 },
  },
  revoked: { status: 400, body: { error: 'invalid_grant' } },
  down: { status: 503, body: { error: 'temporarily_unavailable' } },
} satisfies Record<string, Answer>;

/** A fake `fetch`: records every request, answers from a queue (the last answer repeats). */
export function fakeFetch(queue: Answer[]) {
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  let i = 0;
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const raw = init.body ? String(init.body) : undefined;
    calls.push({
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: raw && raw.startsWith('{') ? JSON.parse(raw) : raw,
    });
    const a = queue[Math.min(i++, queue.length - 1)] as Answer;
    if ('throws' in a) throw new Error(a.throws);
    return new Response(JSON.stringify(a.body), { status: a.status });
  };
  return { fetch, calls };
}
