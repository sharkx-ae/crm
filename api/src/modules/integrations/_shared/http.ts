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
  /** Parsed Retry-After / upstream pacing hint in seconds, when provided on 429/503 or usage headers. */
  retryAfterSec?: number | null;
};

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_RETRY_AFTER_SEC = 3600;

/** Parses standard `Retry-After` (delta-seconds or HTTP-date) into bounded seconds, or null. */
export function parseRetryAfterSec(
  headers: Pick<Headers, 'get'> | undefined | null,
  nowMs: number = Date.now(),
): number | null {
  const raw = headers?.get?.('retry-after')?.trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const sec = Number(raw);
    return Number.isFinite(sec) ? Math.max(0, Math.min(MAX_RETRY_AFTER_SEC, sec)) : null;
  }
  const at = Date.parse(raw);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.min(MAX_RETRY_AFTER_SEC, Math.ceil((at - nowMs) / 1000)));
}

/**
 * Parses Meta `X-Business-Use-Case-Usage` / `X-App-Usage` headers into a pacing hint in seconds when
 * an app or business account is at or near its rate limit. Returns null when usage is healthy.
 */
export function parseMetaUsageRetrySec(
  headers: Pick<Headers, 'get'> | undefined | null,
): number | null {
  if (!headers?.get) return null;
  const bucu = headers.get('x-business-use-case-usage');
  if (bucu) {
    try {
      const parsed = JSON.parse(bucu) as Record<string, unknown>;
      let maxSec = 0;
      for (const entries of Object.values(parsed)) {
        if (!Array.isArray(entries)) continue;
        for (const item of entries) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const regain = Number(rec.estimated_time_to_regain_access ?? 0);
          if (Number.isFinite(regain) && regain > 0) {
            maxSec = Math.max(maxSec, Math.min(MAX_RETRY_AFTER_SEC, Math.ceil(regain * 60)));
          }
          const pct = Math.max(
            Number(rec.call_count ?? 0),
            Number(rec.total_cputime ?? 0),
            Number(rec.total_time ?? 0),
          );
          if (Number.isFinite(pct) && pct >= 100) maxSec = Math.max(maxSec, 120);
          else if (Number.isFinite(pct) && pct >= 95) maxSec = Math.max(maxSec, 60);
        }
      }
      if (maxSec > 0) return maxSec;
    } catch {
      // Ignore malformed usage header
    }
  }
  const appUsage = headers.get('x-app-usage');
  if (appUsage) {
    try {
      const rec = JSON.parse(appUsage) as Record<string, unknown>;
      const pct = Math.max(
        Number(rec.call_count ?? 0),
        Number(rec.total_cputime ?? 0),
        Number(rec.total_time ?? 0),
      );
      if (Number.isFinite(pct) && pct >= 100) return 120;
      if (Number.isFinite(pct) && pct >= 95) return 60;
    } catch {
      // Ignore malformed usage header
    }
  }
  return null;
}

/**
 * Streaming byte-counted response reader. Aborts and cancels the underlying stream immediately once
 * `maxBytes` is exceeded so oversized upstream responses cannot buffer in memory.
 */
export async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const len = Number(res.headers?.get?.('content-length') ?? 0);
  if (Number.isFinite(len) && len > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new Error('response_too_large');
  }
  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('response_too_large');
    return text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let total = 0;
  let out = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('response_too_large');
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  } finally {
    reader.releaseLock();
  }
}

export type CircuitState = 'closed' | 'open' | 'half_open';

/** Lightweight per-platform circuit breaker: opens for `openMs` after `threshold` consecutive unavailable failures. */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private halfOpenInFlight = false;
  readonly threshold: number;
  readonly openMs: number;
  private readonly now: () => number;

  constructor(opts: { threshold?: number; openMs?: number; now?: () => number } = {}) {
    this.threshold = opts.threshold ?? 5;
    this.openMs = opts.openMs ?? 30_000;
    this.now = opts.now ?? (() => Date.now());
  }

  state(): CircuitState {
    if (this.openedAt === null) return 'closed';
    if (this.now() - this.openedAt >= this.openMs) return 'half_open';
    return 'open';
  }

  /** Returns false when the circuit is open and the call should fail fast without hitting the network. */
  allow(): boolean {
    const s = this.state();
    if (s === 'closed') return true;
    if (s === 'open') return false;
    if (this.halfOpenInFlight) return false;
    this.halfOpenInFlight = true;
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
    this.halfOpenInFlight = false;
  }

  recordFailure(): void {
    this.halfOpenInFlight = false;
    if (this.openedAt !== null) {
      this.openedAt = this.now();
      return;
    }
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.openedAt = this.now();
    }
  }

  reset(): void {
    this.failures = 0;
    this.openedAt = null;
    this.halfOpenInFlight = false;
  }
}

const breakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(platform: string): CircuitBreaker {
  let b = breakers.get(platform);
  if (!b) {
    b = new CircuitBreaker();
    breakers.set(platform, b);
  }
  return b;
}

export function resetCircuitBreakers(): void {
  for (const b of breakers.values()) b.reset();
}

/** Bounded concurrency pool (no new dependency). Preserves input order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      results[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: cap }, worker));
  return results;
}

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

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function jsonFetch<T extends z.ZodType, E extends Error>(
  schema: T,
  url: string,
  init: RequestInit,
  toError: (failure: HttpFailure) => E,
  opts: {
    fetch?: Fetcher;
    timeoutMs?: number;
    maxBytes?: number;
    circuit?: string | CircuitBreaker;
    /** Number of retries on transient `unavailable` failures (default 0; only use for idempotent calls). */
    retries?: number;
    retryBaseMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<z.infer<T>> {
  const doFetch = opts.fetch ?? ((input, i) => fetch(input, i));
  const maxBytes = opts.maxBytes ?? MAX_RESPONSE_BYTES;
  const breaker =
    typeof opts.circuit === 'string' ? getCircuitBreaker(opts.circuit) : (opts.circuit ?? null);
  const maxRetries = Math.max(0, opts.retries ?? 0);
  const baseMs = opts.retryBaseMs ?? 200;
  const wait = opts.sleep ?? sleep;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (breaker && !breaker.allow()) {
      throw toError({ kind: 'unavailable', status: null, body: undefined, retryAfterSec: 30 });
    }
    // Half-open probes set halfOpenInFlight in allow(); always clear via record* so a thrown path
    // cannot leave the breaker stuck refusing every later call.
    let settled = false;
    const settleFailure = () => {
      if (settled) return;
      settled = true;
      breaker?.recordFailure();
    };
    const settleSuccess = () => {
      if (settled) return;
      settled = true;
      breaker?.recordSuccess();
    };
    try {
      let res: Response;
      try {
        res = await doFetch(url, {
          ...init,
          redirect: 'error',
          signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
      } catch {
        settleFailure();
        if (attempt < maxRetries) {
          const jitter = Math.floor(Math.random() * baseMs);
          await wait(baseMs * 2 ** attempt + jitter);
          continue;
        }
        throw toError({ kind: 'unavailable', status: null, body: undefined });
      }
      let json: unknown;
      try {
        const text = await readBoundedText(res, maxBytes);
        json = text === '' ? undefined : parseJsonExact(text);
      } catch {
        json = undefined;
      }
      if (!res.ok) {
        const retryAfterSec =
          res.status === 429 || res.status === 503 ? parseRetryAfterSec(res.headers) : null;
        const unavailable = res.status >= 500;
        if (unavailable) {
          settleFailure();
          if (attempt < maxRetries) {
            const jitter = Math.floor(Math.random() * baseMs);
            await wait(baseMs * 2 ** attempt + jitter);
            continue;
          }
        } else {
          settleSuccess();
        }
        throw toError({
          kind: unavailable ? 'unavailable' : 'rejected',
          status: res.status,
          body: json,
          ...(retryAfterSec !== null ? { retryAfterSec } : {}),
        });
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        settleFailure();
        throw toError({ kind: 'unavailable', status: null, body: undefined });
      }
      settleSuccess();
      return parsed.data;
    } finally {
      if (breaker && !settled) settleFailure();
    }
  }
  throw toError({ kind: 'unavailable', status: null, body: undefined });
}
