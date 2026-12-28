import type { z } from 'zod';
import { errorBody } from '../../contracts/common.ts';
import { ApiError } from './error.ts';

export { ApiError };

/** The mobile route group (built in M2). The app calls only this; it never holds the internal token. */
export const API_BASE_PATH = '/m/v1';
const DEFAULT_TIMEOUT_MS = 15_000;

export type ApiClientOptions = {
  baseUrl: string;
  getToken: () => Promise<string | null> | string | null;
  /** Called once per expired token: a call that carried it was answered 401, however many were in flight. */
  onUnauthorized?: () => void;
  /** Called on every 404 the api answers. The project provider uses it to notice a client project that was taken away
   * from this person (M10 S8): it asks for the options again and moves on to the first one left. */
  onNotFound?: () => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
  requestId?: () => string;
};

export type RequestInit = {
  method?: string;
  body?: unknown;
  /** false for the calls made before there is a session (sign-in, code, reset). */
  auth?: boolean;
  /** Extra headers, e.g. `x-device-token` on sign-in (the trusted device of this phone). */
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** A file as the body (an upload): sent as it is, with its own content type, instead of JSON. */
  raw?: { body: Blob; contentType: string };
};

export type ApiClient = {
  request<S extends z.ZodType>(schema: S, path: string, init?: RequestInit): Promise<z.infer<S>>;
};

// A correlation id for logs, not a secret: no crypto needed (Hermes has no crypto.randomUUID).
const defaultRequestId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, '') + API_BASE_PATH;
  const nextId = options.requestId ?? defaultRequestId;
  let expiredToken: string | null = null;

  async function request<S extends z.ZodType>(
    schema: S,
    path: string,
    init: RequestInit = {},
  ): Promise<z.infer<S>> {
    const sentToken = init.auth === false ? null : await options.getToken();
    // Set when this very answer ended the session (a 401 for the token in use) or was a 404 to report.
    let endedSession = false;
    let notFound = false;
    const headers: Record<string, string> = {
      accept: 'application/json',
      'x-request-id': nextId(),
      ...init.headers,
    };
    if (sentToken) headers.authorization = `Bearer ${sentToken}`;
    if (init.raw) headers['content-type'] = init.raw.contentType;
    else if (init.body !== undefined) headers['content-type'] = 'application/json';

    const run = async (): Promise<z.infer<S>> => {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(
        () => {
          timedOut = true;
          controller.abort();
        },
        init.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      );

      let res: Response;
      let payload: unknown;
      // The limit runs until the whole answer is read, not only until its first part arrives (M23-04): a body that never
      // ends is a timeout the screen can retry, not a screen that loads for ever.
      try {
        try {
          res = await doFetch(base + path, {
            method: init.method ?? (init.body !== undefined || init.raw ? 'POST' : 'GET'),
            headers,
            body: init.raw
              ? init.raw.body
              : init.body !== undefined
                ? JSON.stringify(init.body)
                : undefined,
            signal: controller.signal,
          });
        } catch {
          throw new ApiError('INTERNAL', 0, { kind: timedOut ? 'timeout' : 'network' });
        }

        if (res.status !== 204) {
          try {
            payload = await res.json();
          } catch {
            throw timedOut
              ? new ApiError('INTERNAL', 0, { kind: 'timeout' })
              : new ApiError('INTERNAL', res.status, { kind: 'contract' });
          }
        }
      } finally {
        clearTimeout(timer);
      }

      if (!res.ok) {
        const parsed = errorBody.safeParse(payload);
        if (!parsed.success) throw new ApiError('INTERNAL', res.status, { kind: 'contract' });
        const { code, details, retryAfterSec } = parsed.data.error;
        // Once per token, however many calls were in flight when it expired. A 401 ends the session only when the token it
        // was sent with is still the one in use (M23-01).
        if (res.status === 401 && sentToken && sentToken !== expiredToken) {
          expiredToken = sentToken;
          if ((await options.getToken()) === sentToken) {
            endedSession = true;
            options.onUnauthorized?.();
          }
        }
        notFound = res.status === 404;
        throw new ApiError(code, res.status, { details, retryAfterSec });
      }

      const ok = schema.safeParse(payload);
      if (!ok.success) throw new ApiError('INTERNAL', res.status, { kind: 'contract' });
      return ok.data;
    };

    let outcome: { value: z.infer<S> } | { error: unknown };
    try {
      outcome = { value: await run() };
    } catch (error) {
      outcome = { error };
    }
    // An answer for a session that is no longer the one in use is dropped, success or error (M23-01, M23-16, M23-17): the
    // person signed out, or someone signed in, while the request was open. It never changes what is on screen, ends a
    // session or shows a message. An answer that itself ended the session is the one exception.
    if (!endedSession && sentToken && (await options.getToken()) !== sentToken) {
      throw new ApiError('INTERNAL', 0, { kind: 'stale' });
    }
    if (notFound) options.onNotFound?.();
    if ('error' in outcome) throw outcome.error;
    return outcome.value;
  }

  return { request };
}
