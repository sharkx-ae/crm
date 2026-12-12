import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export type EmailMessage = {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Which template produced it; only the file transport keeps it (for the e2e helper). */
  template?: string;
};

export type EmailTransport = { send(message: EmailMessage): Promise<void> };

/** Resend over HTTPS with fetch: no SDK. Errors carry the status only, never the body (it can echo the address). */
export function resendTransport(
  apiKey: string,
  opts: {
    fetch?: (input: string, init: RequestInit) => Promise<Response>;
    retries?: number;
    retryBaseMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): EmailTransport {
  const doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const maxRetries = Math.max(0, opts.retries ?? 2);
  const baseMs = opts.retryBaseMs ?? 200;
  const wait = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  return {
    async send({ from, to, subject, text, html }) {
      // One key for the whole retry loop so a timeout after Resend accepted the mail does not send duplicates.
      const idempotencyKey = randomUUID();
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        let res: Response;
        try {
          res = await doFetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              authorization: `Bearer ${apiKey}`,
              'content-type': 'application/json',
              'idempotency-key': idempotencyKey,
            },
            body: JSON.stringify({ from, to: [to], subject, text, html }),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
          });
        } catch (err) {
          if (attempt < maxRetries) {
            await wait(baseMs * 2 ** attempt + Math.floor(Math.random() * baseMs));
            continue;
          }
          throw err;
        }
        try {
          if (res.ok) return;
          const retryable = res.status >= 500 || res.status === 429;
          if (retryable && attempt < maxRetries) {
            const raw = res.headers.get('retry-after');
            const sec = raw && /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
            const delay =
              Number.isFinite(sec) && sec > 0
                ? Math.min(sec * 1000, 5_000)
                : baseMs * 2 ** attempt + Math.floor(Math.random() * baseMs);
            await wait(delay);
            continue;
          }
          throw new Error(`resend responded ${res.status}`);
        } finally {
          await res.body?.cancel().catch(() => {});
        }
      }
    },
  };
}

const MAIL_DIR = fileURLToPath(new URL('../../../.mail/', import.meta.url)); // api/.mail, git-ignored

/** Local development and e2e only: one JSON file per message, newest last by name. */
export function fileTransport(appEnv: string, dir: string = MAIL_DIR): EmailTransport {
  return {
    async send(message) {
      if (appEnv !== 'local') throw new Error('the file email transport is for APP_ENV=local only');
      await mkdir(dir, { recursive: true });
      const name = `${Date.now()}-${randomUUID().slice(0, 8)}.json`;
      await writeFile(`${dir}${name}`, `${JSON.stringify(message, null, 2)}\n`);
    },
  };
}

/** Tests: keeps messages in memory. */
export function memoryTransport(): EmailTransport & { sent: EmailMessage[]; clear(): void } {
  const sent: EmailMessage[] = [];
  return {
    sent,
    clear: () => {
      sent.length = 0;
    },
    async send(message) {
      sent.push(message);
    },
  };
}
