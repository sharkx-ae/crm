// HAND-BUILT (see README.md): answers of `POST /{dataset_id}/events`.
export type Answer = { status: number; body: unknown } | { throws: 'timeout' | 'network' };

export const answers = {
  success: {
    status: 200,
    body: { events_received: 1, messages: [], fbtrace_id: 'AFAKETRACE000001' },
  },
  badParameter: {
    status: 400,
    body: {
      error: {
        message: 'Invalid parameter',
        type: 'OAuthException',
        code: 100,
        error_subcode: 2804009,
        fbtrace_id: 'AFAKETRACE000002',
      },
    },
  },
  badToken: {
    status: 401,
    body: {
      error: {
        message: 'Error validating access token',
        type: 'OAuthException',
        code: 190,
        fbtrace_id: 'AFAKETRACE000003',
      },
    },
  },
  tooMany: {
    status: 429,
    body: { error: { message: 'Rate limited', code: 4, fbtrace_id: 'AFAKETRACE000004' } },
  },
  rateLimit400: {
    status: 400,
    body: { error: { message: 'Rate limited', code: 17, fbtrace_id: 'AFAKETRACE000005' } },
  },
  serverError: {
    status: 500,
    body: { error: { message: 'Unknown error', code: 2, fbtrace_id: 'AFAKETRACE000006' } },
  },
  timeout: { throws: 'timeout' },
} satisfies Record<string, Answer>;

/** A fake `fetch`: records every request, answers from a queue (the last answer repeats). */
export function fakeMeta(queue: Answer[]) {
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  let i = 0;
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const a = queue[Math.min(i++, queue.length - 1)] as Answer;
    if ('throws' in a) throw new Error(a.throws);
    return new Response(JSON.stringify(a.body), { status: a.status });
  };
  return { fetch, calls };
}
