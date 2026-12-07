import type { z } from 'zod';

// F9a: the JSON-over-`fetch` call TikTok (and, in F9b, LinkedIn and Snapchat) use. Google keeps its own client and Meta
// its Graph client. Rules: a bounded timeout, the body parsed by Zod down to the fields we use, a network failure or a
// 5xx is `unavailable` (worth a retry), anything else refused is `rejected`. The error carries no URL, header or body.

export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

/** A platform's own fetch, so a test can stub one platform's network without touching another's. */
export function fetcher(): { fetch: Fetcher; set(f: Fetcher | undefined): void } {
  let current: Fetcher = (input, init) => fetch(input, init);
  return {
    fetch: (input, init) => current(input, init),
    set(f) {
      current = f ?? ((input, init) => fetch(input, init));
    },
  };
}

export type HttpFailure = {
  kind: 'unavailable' | 'rejected';
  /** HTTP status, or null for a network failure, a timeout or an unreadable success body. */
  status: number | null;
  /** The parsed JSON of a refusal (for the platform's own error code), else undefined. Never log it. */
  body: unknown;
};

export const DEFAULT_TIMEOUT_MS = 10_000;

export async function jsonFetch<T extends z.ZodType, E extends Error>(
  schema: T,
  url: string,
  init: RequestInit,
  toError: (failure: HttpFailure) => E,
  opts: { fetch?: Fetcher; timeoutMs?: number } = {},
): Promise<z.infer<T>> {
  const doFetch = opts.fetch ?? ((input, i) => fetch(input, i));
  let res: Response;
  try {
    res = await doFetch(url, {
      ...init,
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    throw toError({ kind: 'unavailable', status: null, body: undefined });
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    throw toError({
      kind: res.status >= 500 ? 'unavailable' : 'rejected',
      status: res.status,
      body: json,
    });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw toError({ kind: 'unavailable', status: null, body: undefined });
  return parsed.data;
}
