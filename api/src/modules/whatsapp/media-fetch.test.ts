import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../../../tests/helpers/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { putToken } from '../integrations/connect/store.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { GraphError, setGraphFetch } from './graph.ts';
import { MAX_MEDIA_ATTEMPTS, queueMediaFetch, sweepMedia } from './media.ts';
import { fetchMedia, sniffImage } from './media-fetch.ts';
import { recordMessageTx } from './record-message.ts';
import { waNumbers } from './schema.ts';

// R7 S1 worker: download one photo with a faked Graph (ok, expired, too big, wrong type, Meta down, no token) and the
// sweep that re-queues lost jobs. The token is a fixed string: it must never come back out of the worker.

const TOKEN = 'EAAFIXTUREphotoTOKEN0123456789';
const ring = parseKeyring(TEST_ENC_KEY);
const meta = {
  appId: TEST_APP_ID,
  appSecret: TEST_APP_SECRET,
  graphVersion: 'v23.0',
  limited: false,
};
const deps = { meta, ring };
const db = rawClient();
const seen: string[] = [];

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.alloc(4),
  Buffer.from('WEBP', 'latin1'),
  Buffer.alloc(16),
]);

beforeAll(() => db.connect());
afterEach(() => {
  setGraphFetch(undefined);
  seen.length = 0;
});
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type Seed = { projectId: string; messageId: string; mediaId: string };
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

/** A client with a connected number (token stored for its WABA) and one customer photo, `pending`. */
async function seedPhoto(o: { token?: boolean; mime?: string } = {}): Promise<Seed> {
  const projectId = randomUUID();
  const wabaId = `1${digits(14)}`;
  const mediaId = `m${digits(12)}`;
  const numberId = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Media ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    const [n] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${digits(8)}`,
        phoneNumberId: `pn-${randomUUID()}`,
        wabaId,
      })
      .returning({ id: waNumbers.id });
    if (o.token !== false) {
      const [integration] = await tx
        .insert(integrations)
        .values({ projectId, platform: 'whatsapp', status: 'connected', mode: 'live' })
        .returning({ id: integrations.id });
      if (!integration) throw new Error('integration insert returned nothing');
      await putToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: wabaId,
        value: TOKEN,
        expiresAt: null,
      });
    }
    return n?.id ?? '';
  });
  const out = await withSystem(projectId, (tx) =>
    recordMessageTx(tx, {
      projectId,
      numberId,
      waMessageId: `wamid.M_${randomUUID()}`,
      direction: 'in',
      customerPhone: `+97150${digits(7)}`,
      ts: '2026-11-20T10:00:00.000Z',
      type: 'image',
      text: 'caption',
      origin: 'history',
      media: { id: mediaId, mime: o.mime ?? 'image/jpeg' },
    }),
  );
  return { projectId, messageId: out.result.messageId, mediaId };
}

type Plan = {
  info?: () => Response;
  bytes?: () => Response;
};
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function fakeGraph(seed: Seed, plan: Plan) {
  setGraphFetch(async (url, init) => {
    const u = new URL(url);
    const auth = (init.headers as Record<string, string> | undefined)?.authorization;
    seen.push(
      `${u.hostname}${u.pathname.replace(/\/v\d+\.\d+/, '')} ${auth === `Bearer ${TOKEN}` ? 'bearer' : 'nobearer'}`,
    );
    if (u.hostname === 'graph.facebook.com' && u.pathname.endsWith(`/${seed.mediaId}`)) {
      return (
        plan.info?.() ??
        json(200, {
          url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1',
          mime_type: 'image/jpeg',
          file_size: JPEG.length,
        })
      );
    }
    if (u.hostname === 'lookaside.fbsbx.com') {
      return plan.bytes?.() ?? new Response(new Uint8Array(JPEG), { status: 200 });
    }
    return json(404, {});
  });
}

const row = async (seed: Seed) =>
  (
    await db.query<{
      status: string;
      attempts: number;
      mime: string | null;
      size: number | null;
      has_bytes: boolean;
    }>(
      `select status, attempts, mime, size, bytes is not null as has_bytes from wa_media where message_id = $1`,
      [seed.messageId],
    )
  ).rows[0];

describe('wa.media.fetch', () => {
  it('downloads a photo with the WABA token and stores what the bytes are', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, {});
    expect(await fetchMedia(seed, deps)).toBe('ready');
    expect(await row(seed)).toMatchObject({
      status: 'ready',
      mime: 'image/jpeg',
      size: JPEG.length,
      has_bytes: true,
      attempts: 1,
    });
    expect(seen).toEqual([
      expect.stringMatching(/^graph\.facebook\.com\/.+ bearer$/),
      'lookaside.fbsbx.com/whatsapp_business/attachments/ bearer',
    ]);
    const stored = (
      await db.query<{ bytes: Buffer }>('select bytes from wa_media where message_id = $1', [
        seed.messageId,
      ])
    ).rows[0]?.bytes;
    expect(stored?.equals(JPEG)).toBe(true);
  });

  it('stores png and webp by their own signature, even when Meta calls them something else', async () => {
    for (const [bytes, mime] of [
      [PNG, 'image/png'],
      [WEBP, 'image/webp'],
    ] as const) {
      const seed = await seedPhoto();
      fakeGraph(seed, { bytes: () => new Response(new Uint8Array(bytes), { status: 200 }) });
      expect(await fetchMedia(seed, deps)).toBe('ready');
      expect((await row(seed))?.mime).toBe(mime);
    }
  });

  it('a second run on a ready photo does nothing', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, {});
    await fetchMedia(seed, deps);
    seen.length = 0;
    expect(await fetchMedia(seed, deps)).toBe('skipped');
    expect(seen).toEqual([]);
  });

  it('an expired or unknown media id keeps the label: failed, no bytes, no retry', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, {
      info: () => json(404, { error: { code: 100, message: 'Unsupported get request' } }),
    });
    expect(await fetchMedia(seed, deps)).toBe('failed');
    expect(await row(seed)).toMatchObject({ status: 'failed', has_bytes: false });
  });

  it('a download URL that has expired (403 on the bytes) is final too', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, { bytes: () => new Response('expired', { status: 403 }) });
    expect(await fetchMedia(seed, deps)).toBe('failed');
    expect((await row(seed))?.status).toBe('failed');
  });

  it('Meta throttling (429, or a rate-limit code) is retried, not given up on', async () => {
    for (const reply of [
      () => json(429, {}),
      () => json(400, { error: { code: 613, message: 'calls too fast' } }),
    ]) {
      const seed = await seedPhoto();
      fakeGraph(seed, { info: reply });
      await expect(fetchMedia(seed, deps)).rejects.toThrow(/retry/);
      expect((await row(seed))?.status).toBe('pending');
    }
  });

  it('a stored photo tells the open chat through the change feed', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, {});
    await fetchMedia(seed, deps);
    const conv = (
      await db.query<{ conversation_id: string }>(
        'select conversation_id from wa_messages where id = $1',
        [seed.messageId],
      )
    ).rows[0]?.conversation_id;
    expect(
      Number(
        (
          await db.query<{ n: string }>(
            `select count(*) as n from change_feed where project_id = $1 and kind = 'message' and ref_id = $2`,
            [seed.projectId, conv],
          )
        ).rows[0]?.n,
      ),
    ).toBeGreaterThanOrEqual(1);
  });

  it('over 5 MB is refused, by the announced size and by the real body', async () => {
    const announced = await seedPhoto();
    fakeGraph(announced, {
      info: () =>
        json(200, {
          url: 'https://lookaside.fbsbx.com/x',
          mime_type: 'image/jpeg',
          file_size: 5 * 1024 * 1024 + 1,
        }),
    });
    expect(await fetchMedia(announced, deps)).toBe('failed');
    expect(seen.some((s) => s.startsWith('lookaside'))).toBe(false);

    const lying = await seedPhoto();
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024, 1)]);
    fakeGraph(lying, { bytes: () => new Response(new Uint8Array(big), { status: 200 }) });
    expect(await fetchMedia(lying, deps)).toBe('failed');
    expect(await row(lying)).toMatchObject({ status: 'failed', has_bytes: false });
  });

  it('a non-image type is refused: by Meta’s mime, and by the signature of the bytes', async () => {
    const pdf = await seedPhoto();
    fakeGraph(pdf, {
      info: () =>
        json(200, {
          url: 'https://lookaside.fbsbx.com/x',
          mime_type: 'application/pdf',
          file_size: 10,
        }),
    });
    expect(await fetchMedia(pdf, deps)).toBe('failed');

    const svg = await seedPhoto();
    fakeGraph(svg, {
      bytes: () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { status: 200 }),
    });
    expect(await fetchMedia(svg, deps)).toBe('failed');
    expect(await row(svg)).toMatchObject({ status: 'failed', has_bytes: false });
  });

  it('Meta being down is retried by the queue (the row stays pending), then given up on the last attempt', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, { info: () => json(503, {}) });
    for (let i = 1; i < MAX_MEDIA_ATTEMPTS; i++) {
      await expect(fetchMedia(seed, deps)).rejects.toThrow(/retry/);
      expect(await row(seed)).toMatchObject({ status: 'pending', attempts: i });
    }
    expect(await fetchMedia(seed, deps)).toBe('failed');
    expect(await row(seed)).toMatchObject({ status: 'failed', attempts: MAX_MEDIA_ATTEMPTS });
    // The error carries no token, id or URL.
    const err = await fetchMedia(await seedPhoto(), deps).catch((e: unknown) => e);
    expect(String(err)).not.toContain(TOKEN);
  });

  it('refuses to send the token to a host that is not Meta’s', async () => {
    const seed = await seedPhoto();
    fakeGraph(seed, {
      info: () =>
        json(200, { url: 'https://evil.example/steal', mime_type: 'image/jpeg', file_size: 5 }),
    });
    expect(await fetchMedia(seed, deps)).toBe('failed');
    expect(seen.some((s) => s.startsWith('evil.example'))).toBe(false);
  });

  it('a number with no stored token (disconnected) keeps the label', async () => {
    const seed = await seedPhoto({ token: false });
    fakeGraph(seed, {});
    expect(await fetchMedia(seed, deps)).toBe('failed');
    expect(seen).toEqual([]);
  });

  it('a worker with no Meta settings does nothing and leaves the row pending', async () => {
    const seed = await seedPhoto();
    expect(await fetchMedia(seed, { meta: null, ring })).toBe('not_configured');
    expect((await row(seed))?.status).toBe('pending');
  });
});

describe('sniffImage', () => {
  it('recognises jpeg, png and webp and nothing else', () => {
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(WEBP)).toBe('image/webp');
    expect(sniffImage(Buffer.from('GIF89a....'))).toBeNull();
    expect(sniffImage(Buffer.from('<svg></svg>'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe('media queue and sweep', () => {
  it('queues one job per photo, and a failed enqueue is swallowed (the sweep covers it)', async () => {
    const send = vi.fn(async () => 'job');
    await queueMediaFetch('p', 'm', send as never);
    expect(send).toHaveBeenCalledWith(
      'wa.media.fetch',
      { messageId: 'm', projectId: 'p' },
      expect.objectContaining({ singletonKey: 'media:m' }),
    );
    await expect(
      queueMediaFetch('p', 'm', (async () => {
        throw new Error('queue down');
      }) as never),
    ).resolves.toBeUndefined();
  });

  it('re-queues only old pending rows still under the attempt limit, and closes the exhausted ones', async () => {
    const fresh = await seedPhoto();
    const old = await seedPhoto();
    const spent = await seedPhoto();
    const done = await seedPhoto();
    await db.query(
      `update wa_media set created_at = now() - interval '1 hour' where message_id = any($1)`,
      [[old.messageId, spent.messageId, done.messageId]],
    );
    await db.query(`update wa_media set attempts = $2 where message_id = $1`, [
      spent.messageId,
      MAX_MEDIA_ATTEMPTS,
    ]);
    await db.query(`update wa_media set status = 'failed' where message_id = $1`, [done.messageId]);

    const sent: string[] = [];
    const out = await sweepMedia({
      enqueue: (async (_name: string, data: { messageId: string }) => {
        sent.push(data.messageId);
        return 'job';
      }) as never,
    });
    expect(out.requeued).toBeGreaterThanOrEqual(1);
    expect(sent).toContain(old.messageId);
    expect(sent).not.toContain(fresh.messageId); // its job is still in flight
    expect(sent).not.toContain(spent.messageId);
    expect(sent).not.toContain(done.messageId);
    expect((await row(spent))?.status).toBe('failed'); // closed: the sweep never loops on it
    expect((await row(old))?.status).toBe('pending');
    // A second sweep sends nothing for the closed row.
    const again: string[] = [];
    await sweepMedia({
      enqueue: (async (_n: string, d: { messageId: string }) => {
        again.push(d.messageId);
        return 'job';
      }) as never,
    });
    expect(again).not.toContain(spent.messageId);
  });
});

describe('GraphError', () => {
  it('exposes no token or url through its message', () => {
    const e = new GraphError('rejected', { status: 404 });
    expect(JSON.stringify(e)).not.toContain('http');
  });
});
