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

/**
 * `JSON.parse`, except an integer of 16 digits or more is kept as a string. Platform ids are 64-bit
 * (`7300000000000000001`); `JSON.parse` rounds those, and a rounded id is a different lead.
 * Numbers inside strings are left alone.
 */
export function parseJsonExact(text: string): unknown {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? '';
    if (c === '"') {
      const start = i;
      i += 1;
      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      out += text.slice(start, i);
      continue;
    }
    if (c === '-' || (c >= '0' && c <= '9')) {
      const start = i;
      if (text[i] === '-') i += 1;
      const digits = i;
      while (i < text.length && (text[i] ?? '') >= '0' && (text[i] ?? '') <= '9') i += 1;
      const next = text[i];
      const wide = i - digits >= 16 && next !== '.' && next !== 'e' && next !== 'E';
      out += wide ? `"${text.slice(start, i)}"` : text.slice(start, i);
      continue;
    }
    out += c;
    i += 1;
  }
  return JSON.parse(out);
}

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
    const text = await res.text();
    json = text === '' ? undefined : parseJsonExact(text);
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
