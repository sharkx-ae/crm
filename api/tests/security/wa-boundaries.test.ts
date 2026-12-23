import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { getPool } from '../../src/db/index.ts';
import { stopQueue } from '../../src/lib/queue/index.ts';
import { type ObjectHandler, processWebhookRow } from '../../src/modules/webhooks/index.ts';
import { processWhatsappPayload } from '../../src/modules/whatsapp/process.ts';
import { deliverFixture, newWaClient } from '../helpers/wa-client.ts';
import { metaTestEnv, webhookFixture } from '../helpers/whatsapp.ts';

// F3b plan §9.4. Static: the message path never decrypts a token or posts /messages, and only the number
// router reads wa_numbers with a null project. Runtime: one shuffled replay leaves no phone, name or body in the logs.
// Fixtures only — nothing here was checked against a real Meta account.

const rel = (f: string) => relative('.', f).replaceAll('\\', '/');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const srcFiles = () =>
  files('src')
    .map(rel)
    .filter((f) => !f.endsWith('.test.ts'));
const read = (f: string) => readFileSync(f, 'utf8');

const MESSAGE_PATH = [
  'src/modules/whatsapp/payload.ts',
  'src/modules/whatsapp/process.ts',
  'src/modules/whatsapp/record-message.ts',
  'src/modules/whatsapp/history.ts',
  'src/modules/whatsapp/state-sync.ts',
  'src/modules/whatsapp/route-number.ts',
];

const TOKENISH = /openToken|integrationTokens|from ['"][^'"]*\/graph\.ts['"]/;
const LOG_CALL = /\b(?:console|log)\.(?:log|info|warn|error|debug)\b/;
const SENSITIVE =
  /\$\{[^}]*\b(?:text|body|phone|wa_id|name)\b|\b(?:text|body|phone|wa_id|name)\s*:/;

/** The text of each `withSystem(null, ...)` call, parentheses balanced, so a file that also mentions numbers elsewhere does not count. */
function nullSystemCalls(text: string): string[] {
  const out: string[] = [];
  const re = /withSystem\(\s*null\s*,/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const open = text.indexOf('(', m.index);
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') {
        depth--;
        if (depth === 0) {
          out.push(text.slice(open, i + 1));
          break;
        }
      }
    }
  }
  return out;
}

describe('WhatsApp boundaries', () => {
  it('reads wa_numbers under withSystem(null) only from the number router', () => {
    const both = srcFiles().filter((f) =>
      nullSystemCalls(read(f)).some((call) => /\bwaNumbers\b|wa_numbers/.test(call)),
    );
    expect(both).toEqual(['src/modules/whatsapp/route-number.ts']);
  });

  it('decrypts tokens only in sync and health', () => {
    const callers = files('src/modules/whatsapp')
      .map(rel)
      .filter((f) => !f.endsWith('.test.ts') && /\bopenToken\b/.test(read(f)));
    expect(callers.sort()).toEqual([
      'src/modules/whatsapp/health.ts',
      'src/modules/whatsapp/sync.ts',
    ]);
  });

  it('keeps tokens and Graph off the message path', () => {
    const webhookFiles = srcFiles().filter(
      (f) => f.startsWith('src/modules/webhooks/') || f.startsWith('src/routes/webhooks/'),
    );
    const offenders = [...MESSAGE_PATH, ...webhookFiles].filter((f) => TOKENISH.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('posts to the WhatsApp messages endpoint from one place only', () => {
    // The inbox GET url ends in `/messages`. That is a CRM read, not Graph's send call.
    // R8 (change order 2026-12-21): the single Graph send call is `sendTextMessage` in graph.ts, called only by the
    // worker (send-worker.ts) for a row staff queued. No other file in the module may name the endpoint.
    const hits = files('src/modules/whatsapp')
      .map(rel)
      .filter(
        (f) =>
          !f.endsWith('.test.ts') &&
          !f.startsWith('src/modules/whatsapp/inbox/') &&
          f !== 'src/modules/whatsapp/graph.ts' &&
          /\/messages\b/.test(read(f)),
      );
    expect(hits).toEqual([]);
    // And the one caller of each send helper is the worker's deliver step. R15 (change order 2026-12-22): a file goes
    // out through exactly two more helpers, `uploadMedia` and `sendMediaMessage`, called from the same file and nowhere else.
    for (const helper of ['sendTextMessage', 'sendMediaMessage', 'uploadMedia']) {
      const callers = files('src/modules/whatsapp')
        .map(rel)
        .filter((f) => !f.endsWith('.test.ts') && new RegExp(`\\b${helper}\\(`).test(read(f)))
        .filter((f) => f !== 'src/modules/whatsapp/graph.ts');
      expect(callers, helper).toEqual(['src/modules/whatsapp/send-worker.ts']);
    }
  });

  it('does not interpolate a message, a phone or a name into a log on the import path', () => {
    const watched = [
      'src/modules/whatsapp/payload.ts',
      'src/modules/whatsapp/record-message.ts',
      'src/modules/whatsapp/history.ts',
    ];
    const hits = watched.flatMap((f) =>
      read(f)
        .split('\n')
        .flatMap((line, i) =>
          LOG_CALL.test(line) && SENSITIVE.test(line) ? [`${f}:${i + 1}`] : [],
        ),
    );
    expect(hits).toEqual([]);
  });

  it('adds no WhatsApp route, and the Meta route stores after the signature', () => {
    const routes = [
      ...read('src/modules/whatsapp/routes.ts').matchAll(/method: '(\w+)',\s*url: '([^']+)'/g),
    ].map((m) => `${m[1]} ${m[2]}`);
    expect(routes).toEqual([
      'GET /projects/:projectId/whatsapp/numbers',
      'POST /projects/:projectId/whatsapp/connect',
      // R7 S2: staff only (contact.delete); both write nothing for another client.
      'GET /projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
      'DELETE /projects/:projectId/whatsapp/numbers/:numberId',
    ]);
    const meta = read('src/routes/webhooks/meta.ts');
    // The import lists both names. The calls are what count: signature, then the envelope JSON.parse, then store.
    const sig = meta.indexOf('verifyMetaSignature(');
    const store = meta.indexOf('storeWebhook(');
    expect(sig).toBeGreaterThan(-1);
    expect(store).toBeGreaterThan(sig);
    expect(meta).not.toMatch(/whatsapp\/payload|parseMessages|parseHistory|parseAccountUpdate/);
  });
});

const REPLAY = [
  'history-chunk-1',
  'history-chunk-2',
  'history-chunk-3',
  'history-media-followup',
  'messages-known-open',
  'messages-unknown',
  'messages-media',
  'echo-known',
  'echo-same-as-history',
  'state-sync-add-existing',
];

const TEXT_KEYS = new Set(['body', 'name', 'caption']);

/** Phones and message text from the fixtures this replay actually delivers. */
function secretsOf(name: string): string[] {
  const out = new Set<string>();
  const walk = (value: unknown, key: string) => {
    if (typeof value === 'string') {
      if (TEXT_KEYS.has(key) && value.length >= 8 && !/^\d+$/.test(value)) out.add(value);
      for (const m of value.matchAll(/971\d{6,}/g)) {
        out.add(m[0]);
        out.add(`+${m[0]}`);
      }
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  walk(JSON.parse(webhookFixture(name).toString('utf8')), '');
  return [...out];
}

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const swap = a[i] as T;
    a[i] = a[j] as T;
    a[j] = swap;
  }
  return a;
}

function textOf(chunk: unknown): string {
  if (typeof chunk === 'string') return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk).toString('utf8');
  return String(chunk);
}

describe('WhatsApp log hygiene', () => {
  const enqueue = vi.fn(async () => 'job-1');
  let app: FastifyInstance;
  const handlers = new Map<string, ObjectHandler>([
    ['whatsapp_business_account', processWhatsappPayload],
  ]);

  beforeAll(async () => {
    app = await buildApp(metaTestEnv(), { enqueue: enqueue as never });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await stopQueue();
    await getPool().end();
  });

  it('prints no phone, name or message body during one shuffled replay', async () => {
    const seed = Math.floor(Math.random() * 2 ** 31);
    const secrets = [...new Set(REPLAY.flatMap(secretsOf))];
    expect(secrets).toContain('Layla Hassan');
    expect(secrets).toContain('Before and after');

    const lines: string[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    const stderr = process.stderr.write.bind(process.stderr);
    const take = (chunk: unknown) => {
      lines.push(textOf(chunk));
    };
    process.stdout.write = ((chunk: string | Uint8Array) => {
      take(chunk);
      return stdout(chunk);
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: string | Uint8Array) => {
      take(chunk);
      return stderr(chunk);
    }) as typeof process.stderr.write;
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      }),
    );

    try {
      const c = await newWaClient();
      const ids: string[] = [];
      for (const name of REPLAY) ids.push(await deliverFixture(app, name, c));
      for (const id of shuffled(ids, prng(seed))) await processWebhookRow(id, handlers);
    } finally {
      process.stdout.write = stdout as typeof process.stdout.write;
      process.stderr.write = stderr as typeof process.stderr.write;
      for (const spy of spies) spy.mockRestore();
    }

    const dumped = lines.join('\n');
    const leaked = secrets.filter((s) => dumped.includes(s));
    expect(leaked, `seed ${seed}`).toEqual([]);
  }, 60_000);
});
