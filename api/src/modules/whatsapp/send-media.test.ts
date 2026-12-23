import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import * as f from '../../../tests/helpers/files.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import { TEST_APP_ID, TEST_APP_SECRET, TEST_ENC_KEY } from '../../../tests/helpers/whatsapp.ts';
import { WA_MAX_FILE_BYTES, WA_WINDOW_MS } from '../../contracts/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { parseKeyring } from '../../lib/crypto/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { putToken } from '../integrations/connect/store.ts';
import { integrations } from '../integrations/hub/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { setGraphFetch } from './graph.ts';
import { getInboxThread } from './inbox/thread.ts';
import { recordMessageTx } from './record-message.ts';
import { waNumbers } from './schema.ts';
import { retryWhatsAppMessage, sendWhatsAppMedia } from './send.ts';
import { deliverMessage, STUCK_SEND_AFTER_MS, sweepStuckSends } from './send-worker.ts';

// R15 S2 and S3 on a real database with a faked Graph: what may be sent (decided from the bytes), the sizes, who may send,
// double submit, and the worker: upload, then send, never twice.

const TOKEN = 'EAAFIXTUREmediaTOKEN0123456789';
const ring = parseKeyring(TEST_ENC_KEY);
const meta = {
  appId: TEST_APP_ID,
  appSecret: TEST_APP_SECRET,
  graphVersion: 'v23.0',
  limited: false,
};
const deps = { meta, ring };
const db = rawClient();
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
const noQueue = { enqueue: async () => 'job' };
const now = new Date('2026-12-20T12:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

beforeAll(() => db.connect());
afterEach(() => setGraphFetch(undefined));
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type World = {
  projectId: string;
  conversationId: string;
  staff: ResolvedSession;
  client: ResolvedSession;
  phoneNumberId: string;
};

async function world(
  o: { inboundAgo?: number; health?: 'connected' | 'broken' } = {},
): Promise<World> {
  const projectId = randomUUID();
  const wabaId = `1${digits(14)}`;
  const phoneNumberId = `pn-${randomUUID()}`;
  const staffUser = await seedUser({ role: 'manager' });
  const clientUser = await seedUser({ role: 'client' });
  const numberId = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Media ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    const [n] = await tx
      .insert(waNumbers)
      .values({
        projectId,
        phoneE164: `+9714${digits(8)}`,
        phoneNumberId,
        wabaId,
        health: o.health ?? 'connected',
      })
      .returning({ id: waNumbers.id });
    const [integration] = await tx
      .insert(integrations)
      .values({ projectId, platform: 'whatsapp', status: 'connected', mode: 'live' })
      .returning({ id: integrations.id });
    if (!integration) throw new Error('no integration');
    await putToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: wabaId,
      value: TOKEN,
      expiresAt: null,
    });
    return n?.id ?? '';
  });
  const out = await withSystem(projectId, (tx) =>
    recordMessageTx(tx, {
      projectId,
      numberId,
      waMessageId: `wamid.IN_${randomUUID()}`,
      direction: 'in',
      customerPhone: `+97150${digits(7)}`,
      ts: ago(o.inboundAgo ?? 60_000),
      type: 'text',
      text: 'hello',
      origin: 'customer',
    }),
  );
  const conv = await db.query<{ conversation_id: string }>(
    'select conversation_id from wa_messages where id = $1',
    [out.result.messageId],
  );
  const base = { locale: 'en' as const, stage: 'active' as const, sessionId: randomUUID() };
  return {
    projectId,
    conversationId: conv.rows[0]?.conversation_id ?? '',
    phoneNumberId,
    staff: {
      ...base,
      userId: staffUser.id,
      role: 'manager',
      projectIds: [],
      name: 'S',
      email: staffUser.email,
    },
    client: {
      ...base,
      userId: clientUser.id,
      role: 'client',
      projectIds: [projectId],
      name: 'C',
      email: clientUser.email,
    },
  };
}

const send = (
  w: World,
  bytes: Buffer,
  q: { fileName?: string; caption?: string; id?: string } = {},
  at = now,
  who: ResolvedSession = w.staff,
) =>
  sendWhatsAppMedia(
    who,
    w.projectId,
    w.conversationId,
    {
      clientRequestId: q.id ?? randomUUID(),
      fileName: q.fileName ?? 'file.bin',
      ...(q.caption === undefined ? {} : { caption: q.caption }),
    },
    bytes,
    { ...noQueue, now: () => at },
  );

const rowOf = async (id: string) =>
  (
    await db.query<{
      status: string | null;
      error_code: string | null;
      wa: string;
      type: string;
      text: string | null;
    }>(
      'select status, error_code, wa_message_id as wa, type, text from wa_messages where id = $1',
      [id],
    )
  ).rows[0];
const mediaOf = async (id: string) =>
  (
    await db.query<{
      media_id: string;
      mime: string;
      size: number;
      file_name: string | null;
      status: string;
    }>('select media_id, mime, size, file_name, status from wa_media where message_id = $1', [id])
  ).rows[0];

async function reason(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return (e.details?.reason as string | undefined) ?? e.code;
    throw e;
  }
  return undefined;
}

type Call = { path: string; form: FormData | null; json: Record<string, unknown> | null };
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A Graph that records every call; `upload` and `message` shape the answers. */
function graph(
  calls: Call[],
  plan: {
    upload?: (n: number) => Response | Promise<Response>;
    message?: (n: number) => Response | Promise<Response>;
  } = {},
) {
  let uploads = 0;
  let messages = 0;
  setGraphFetch(async (url, init) => {
    const path = new URL(url).pathname.replace(/\/v\d+\.\d+/, '');
    const form = init.body instanceof FormData ? init.body : null;
    const json = typeof init.body === 'string' ? (JSON.parse(init.body) as never) : null;
    calls.push({ path, form, json });
    if (path.endsWith('/media')) {
      uploads += 1;
      return plan.upload ? plan.upload(uploads) : ok({ id: 'META_MEDIA_1' });
    }
    messages += 1;
    return plan.message
      ? plan.message(messages)
      : ok({ messages: [{ id: `wamid.OUT_${randomUUID()}` }] });
  });
}
const sends = (calls: Call[]) => calls.filter((c) => c.path.endsWith('/messages'));
const uploads = (calls: Call[]) => calls.filter((c) => c.path.endsWith('/media'));

describe('R15 send a file: rules', () => {
  it('stores a pending crm row and the ready file, with one audit row and no name or caption in it', async () => {
    const w = await world();
    const out = await send(w, f.PNG, { fileName: 'Secret plan.png', caption: 'Our new villa' });
    expect(out).toMatchObject({ status: 'pending', duplicate: false });
    expect(await rowOf(out.messageId)).toMatchObject({
      status: 'pending',
      type: 'image',
      text: 'Our new villa',
      wa: `crm:${out.messageId}`,
    });
    expect(await mediaOf(out.messageId)).toMatchObject({
      status: 'ready',
      mime: 'image/png',
      size: f.PNG.length,
      media_id: `crm:${out.messageId}`,
    });
    const audits = await db.query<{ meta: Record<string, unknown>; actor_kind: string }>(
      `select meta, actor_kind from audit_log where action = 'whatsapp.message_sent' and entity_id = $1`,
      [out.messageId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]?.meta).toEqual({ conversationId: w.conversationId, type: 'image' });
    expect(JSON.stringify(audits.rows)).not.toMatch(/Secret|villa|png/);
  });

  it('decides the type from the bytes: a png named .pdf is a photo, a pdf named .jpg is a document', async () => {
    const w = await world();
    const png = await send(w, f.PNG, { fileName: 'brochure.pdf' });
    expect((await rowOf(png.messageId))?.type).toBe('image');
    expect((await mediaOf(png.messageId))?.mime).toBe('image/png');
    const pdf = await send(w, f.PDF, { fileName: 'photo.jpg' });
    expect((await rowOf(pdf.messageId))?.type).toBe('document');
    expect((await mediaOf(pdf.messageId))?.mime).toBe('application/pdf');
  });

  it.each([
    ['jpeg', f.JPEG, 'image'],
    ['mp4', f.MP4, 'video'],
    ['3gpp', f.GPP, 'video'],
    ['pdf', f.PDF, 'document'],
    ['txt', f.TXT, 'document'],
    ['docx', f.DOCX, 'document'],
    ['xlsx', f.XLSX, 'document'],
    ['pptx', f.PPTX, 'document'],
    ['doc', f.DOC, 'document'],
    ['xls', f.XLS, 'document'],
    ['ppt', f.PPT, 'document'],
  ] as const)('accepts a %s as a %s', async (_n, bytes, type) => {
    const w = await world();
    const out = await send(w, bytes);
    expect((await rowOf(out.messageId))?.type).toBe(type);
  });

  it.each([
    ['svg', f.SVG],
    ['html', f.HTML],
    ['an exe named .pdf', f.EXE],
    ['a plain zip', f.PLAIN_ZIP],
    ['a zip that only claims to be Office', f.FAKE_OFFICE],
    ['webp (a sticker format)', f.WEBP],
    ['a voice note', f.OGG_OPUS],
    ['mp3', f.MP3],
    ['heic', f.HEIC],
  ])('refuses %s with type_not_allowed and stores nothing', async (_n, bytes) => {
    const w = await world();
    expect(await reason(send(w, bytes, { fileName: 'a.pdf' }))).toBe('type_not_allowed');
    const n = await db.query(
      `select 1 from wa_messages where conversation_id = $1 and origin = 'crm'`,
      [w.conversationId],
    );
    expect(n.rows).toHaveLength(0);
  });

  it('refuses an empty body and a body that is only text with markup', async () => {
    const w = await world();
    expect(await reason(send(w, Buffer.alloc(0)))).toBe('empty');
    expect(await reason(send(w, Buffer.from('<script>x</script>')))).toBe('type_not_allowed');
  });

  it('size boundaries: a photo up to 5 MB, a document or video up to 16 MB, one byte more is too_large', async () => {
    const w = await world();
    const grow = (head: Buffer, size: number) =>
      Buffer.concat([head, Buffer.alloc(size - head.length, 7)]);
    const MB5 = 5 * 1024 * 1024;
    expect((await send(w, grow(f.PNG, MB5))).status).toBe('pending');
    expect(await reason(send(w, grow(f.PNG, MB5 + 1)))).toBe('too_large');
    expect((await send(w, grow(f.PDF, WA_MAX_FILE_BYTES))).status).toBe('pending');
    expect(await reason(send(w, grow(f.PDF, WA_MAX_FILE_BYTES + 1)))).toBe('too_large');
    expect((await send(w, grow(f.MP4, WA_MAX_FILE_BYTES))).status).toBe('pending');
    expect(await reason(send(w, grow(f.MP4, WA_MAX_FILE_BYTES + 1)))).toBe('too_large');
  });

  it('cleans the file name (no path, no control characters, 120 characters) and caps the caption', async () => {
    const w = await world();
    const out = await send(w, f.PDF, { fileName: `..\\evil\\${'x'.repeat(200)}\u0007.pdf` });
    const name = (await mediaOf(out.messageId))?.file_name ?? '';
    expect(name).toHaveLength(120);
    expect(name.endsWith('.pdf')).toBe(true);
    expect(name.includes('\u0007') || /[\\/]/.test(name)).toBe(false);
    await expect(send(w, f.PDF, { caption: 'c'.repeat(1025) })).rejects.toThrow();
    const empty = await send(w, f.PDF, { caption: '  \u0000 ' });
    expect((await rowOf(empty.messageId))?.text).toBeNull();
  });

  it('a name never decides the type: run.js holding text is stored and sent as run.txt, a pdf named .exe as .pdf', async () => {
    const w = await world();
    const js = await send(w, f.TXT, { fileName: 'run.js' });
    expect((await mediaOf(js.messageId))?.file_name).toBe('run.txt');
    const exe = await send(w, f.PDF, { fileName: 'setup.exe' });
    expect((await mediaOf(exe.messageId))?.file_name).toBe('setup.pdf');
    const ok = await send(w, f.PDF, { fileName: 'Brochure.pdf' });
    expect((await mediaOf(ok.messageId))?.file_name).toBe('Brochure.pdf');
  });

  it('a double submit with the same request id is one message and one file', async () => {
    const w = await world();
    const id = randomUUID();
    const a = await send(w, f.PDF, { id });
    const b = await send(w, f.PDF, { id });
    expect(b).toMatchObject({ messageId: a.messageId, duplicate: true });
    const n = await db.query<{ n: string }>(
      `select count(*) as n from wa_messages where conversation_id = $1 and origin = 'crm'`,
      [w.conversationId],
    );
    expect(Number(n.rows[0]?.n)).toBe(1);
  });

  it('window: refused at 24 h exactly, accepted one second before; a broken number refuses', async () => {
    const w = await world({ inboundAgo: 0 });
    const inbound = await db.query<{ t: Date }>(
      'select last_inbound_at as t from wa_conversations where id = $1',
      [w.conversationId],
    );
    const at = new Date(inbound.rows[0]?.t.getTime() ?? 0);
    expect(await reason(send(w, f.PDF, {}, new Date(at.getTime() + WA_WINDOW_MS)))).toBe(
      'window_closed',
    );
    expect((await send(w, f.PDF, {}, new Date(at.getTime() + WA_WINDOW_MS - 1000))).status).toBe(
      'pending',
    );
    const broken = await world({ health: 'broken' });
    expect(await reason(send(broken, f.PDF))).toBe('number_not_connected');
  });

  it('a client user sends on its own project; on another project it is NOT_FOUND', async () => {
    const w = await world();
    const mine = await send(w, f.PDF, {}, now, w.client);
    const a = await db.query<{ actor_kind: string }>(
      `select actor_kind from audit_log where action = 'whatsapp.message_sent' and entity_id = $1`,
      [mine.messageId],
    );
    expect(a.rows).toEqual([{ actor_kind: 'client' }]);
    const other = await world();
    await expect(
      sendWhatsAppMedia(
        w.client,
        other.projectId,
        other.conversationId,
        { clientRequestId: randomUUID(), fileName: 'a.pdf' },
        f.PDF,
        { ...noQueue, now: () => now },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('shows the file in the thread at once, with name, size, type and the pending clock', async () => {
    const w = await world();
    const out = await send(w, f.PDF, { fileName: 'Terms.pdf', caption: 'Please read' });
    const page = await getInboxThread(w.staff, w.projectId, w.conversationId, {});
    expect(page.messages.find((m) => m.id === out.messageId)).toMatchObject({
      type: 'document',
      text: 'Please read',
      status: 'pending',
      media: 'ready',
      file: { name: 'Terms.pdf', size: f.PDF.length, mime: 'application/pdf' },
    });
  });
});

describe('R15 send a file: worker', () => {
  const deliver = (w: World, id: string, retry = 0) =>
    deliverMessage({ messageId: id, projectId: w.projectId }, retry, deps);

  it('uploads, then sends a photo with its caption, stores the wamid and the media id, sends once', async () => {
    const w = await world();
    const { messageId } = await send(w, f.JPEG, { caption: 'Before' });
    const calls: Call[] = [];
    graph(calls);
    expect(await deliver(w, messageId)).toBe('sent');
    expect(calls.map((c) => c.path.split('/').slice(-1)[0])).toEqual(['media', 'messages']);
    expect(calls[0]?.path).toContain(w.phoneNumberId);
    const form = calls[0]?.form;
    expect(form?.get('messaging_product')).toBe('whatsapp');
    expect(form?.get('type')).toBe('image/jpeg');
    const file = form?.get('file') as Blob;
    expect(file.type).toBe('image/jpeg');
    expect(file.size).toBe(f.JPEG.length);
    expect(sends(calls)[0]?.json).toMatchObject({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      type: 'image',
      image: { id: 'META_MEDIA_1', caption: 'Before' },
    });
    expect(await rowOf(messageId)).toMatchObject({
      status: 'sent',
      error_code: null,
    });
    expect((await rowOf(messageId))?.wa).toMatch(/^wamid\.OUT_/);
    expect((await mediaOf(messageId))?.media_id).toBe('META_MEDIA_1');
    // A repeat run sends nothing.
    expect(await deliver(w, messageId, 1)).toBe('skipped');
    expect(calls).toHaveLength(2);
  });

  it('sends a document with its cleaned file name and caption, and a video with a caption only', async () => {
    const w = await world();
    const doc = await send(w, f.PDF, { fileName: 'C:\\x\\Brochure 2026.pdf', caption: 'Offer' });
    const docCalls: Call[] = [];
    graph(docCalls);
    expect(await deliver(w, doc.messageId)).toBe('sent');
    expect(uploads(docCalls)[0]?.form?.get('type')).toBe('application/pdf');
    expect(sends(docCalls)[0]?.json).toMatchObject({
      type: 'document',
      document: { id: 'META_MEDIA_1', caption: 'Offer', filename: 'Brochure 2026.pdf' },
    });

    const vid = await send(w, f.MP4, { fileName: 'tour.mp4', caption: 'Tour' });
    const vidCalls: Call[] = [];
    graph(vidCalls);
    expect(await deliver(w, vid.messageId)).toBe('sent');
    expect(sends(vidCalls)[0]?.json).toMatchObject({
      type: 'video',
      video: { id: 'META_MEDIA_1', caption: 'Tour' },
    });
    expect(JSON.stringify(sends(vidCalls)[0]?.json)).not.toContain('filename');

    const bare = await send(w, f.PNG, { fileName: 'a.png' });
    const bareCalls: Call[] = [];
    graph(bareCalls);
    await deliver(w, bare.messageId);
    expect(sends(bareCalls)[0]?.json?.image).toEqual({ id: 'META_MEDIA_1' });
  });

  it('an upload that Meta could not take (503) is retried, and sets no marker: the row stays clean and pending', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    const calls: Call[] = [];
    graph(calls, { upload: () => ok({}, 503) });
    await expect(deliver(w, messageId, 0)).rejects.toThrow();
    expect(await rowOf(messageId)).toMatchObject({ status: 'pending', error_code: null });
    expect(sends(calls)).toHaveLength(0);
    // The queue retries: the upload works now, and the message goes out once.
    const next: Call[] = [];
    graph(next);
    expect(await deliver(w, messageId, 1)).toBe('sent');
    expect(sends(next)).toHaveLength(1);
  });

  it('an upload answer that cannot be read is repeated, never sent as a message; on the last attempt it fails as unavailable', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    const calls: Call[] = [];
    graph(calls, { upload: () => new Response('not json', { status: 200 }) });
    await expect(deliver(w, messageId, 0)).rejects.toThrow();
    expect(sends(calls)).toHaveLength(0);
    expect(await deliver(w, messageId, 3)).toBe('failed');
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unavailable' });
    expect(sends(calls)).toHaveLength(0);
    // Meta never got a message, so Retry is offered and then sends once.
    await retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now });
    const next: Call[] = [];
    graph(next);
    expect(await deliver(w, messageId, 0)).toBe('sent');
    expect(sends(next)).toHaveLength(1);
  });

  it('a file Meta refuses is failed for good with its own reason, and offers no Retry', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    graph([], { upload: () => ok({ error: { code: 131053 } }, 400) });
    expect(await deliver(w, messageId)).toBe('failed');
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'file_rejected' });
    expect(
      await reason(
        retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now }),
      ),
    ).toBe('not_retryable');
  });

  it('a send answer that cannot be read is never resent: unconfirmed; the uploaded id is reused by Retry', async () => {
    const w = await world();
    const { messageId } = await send(w, f.JPEG);
    const calls: Call[] = [];
    graph(calls, { message: () => new Response('garbage', { status: 200 }) });
    expect(await deliver(w, messageId, 0)).toBe('failed');
    expect(await deliver(w, messageId, 1)).toBe('skipped');
    expect(sends(calls)).toHaveLength(1);
    expect(uploads(calls)).toHaveLength(1);
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unconfirmed' });
    await retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now });
    const next: Call[] = [];
    graph(next);
    expect(await deliver(w, messageId, 0)).toBe('sent');
    expect(uploads(next)).toHaveLength(0);
    expect(sends(next)[0]?.json).toMatchObject({ image: { id: 'META_MEDIA_1' } });
  });

  it('a row closed as unconfirmed while the send call was in flight takes the wamid when Meta says yes (M6)', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    const wamid = `wamid.LATE_${randomUUID()}`;
    setGraphFetch(async (url) => {
      if (new URL(url).pathname.endsWith('/media')) return ok({ id: 'M6' });
      // The sweep (or a second attempt) closes the row while the first attempt's call is still out.
      await db.query(
        `update wa_messages set status = 'failed', error_code = 'unconfirmed' where id = $1`,
        [messageId],
      );
      return ok({ messages: [{ id: wamid }] });
    });
    expect(await deliver(w, messageId, 0)).toBe('sent');
    expect(await rowOf(messageId)).toMatchObject({ status: 'sent', error_code: null, wa: wamid });
  });

  it('a row that failed for another reason is not revived by a late success', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    setGraphFetch(async (url) => {
      if (new URL(url).pathname.endsWith('/media')) return ok({ id: 'M6b' });
      await db.query(
        `update wa_messages set status = 'failed', error_code = 'not_on_whatsapp' where id = $1`,
        [messageId],
      );
      return ok({ messages: [{ id: `wamid.NO_${randomUUID()}` }] });
    });
    await deliver(w, messageId, 0);
    expect(await rowOf(messageId)).toMatchObject({
      status: 'failed',
      error_code: 'not_on_whatsapp',
    });
  });

  it('a timeout on the send is unconfirmed (never resent on its own)', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    let n = 0;
    setGraphFetch(async (url) => {
      if (new URL(url).pathname.endsWith('/media')) return ok({ id: 'M2' });
      n += 1;
      throw new Error('socket hang up');
    });
    expect(await deliver(w, messageId, 0)).toBe('failed');
    expect(await deliver(w, messageId, 1)).toBe('skipped');
    expect(n).toBe(1);
    expect((await rowOf(messageId))?.error_code).toBe('unconfirmed');
  });

  it('a refusal on the send (503) clears the marker so the queue retry sends, and the file is not uploaded twice', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    const tag = randomUUID();
    const calls: Call[] = [];
    graph(calls, {
      message: (n) => (n === 1 ? ok({}, 503) : ok({ messages: [{ id: `wamid.OK_${tag}` }] })),
    });
    await expect(deliver(w, messageId, 0)).rejects.toThrow();
    expect((await rowOf(messageId))?.error_code).toBeNull();
    expect(await deliver(w, messageId, 1)).toBe('sent');
    expect(uploads(calls)).toHaveLength(1);
    expect(sends(calls)).toHaveLength(2);
    expect((await rowOf(messageId))?.wa).toBe(`wamid.OK_${tag}`);
  });

  it('a crash after the send call (marker left behind) fails as unconfirmed without touching Meta at all', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    await db.query(`update wa_messages set error_code = 'sending' where id = $1`, [messageId]);
    const calls: Call[] = [];
    graph(calls);
    expect(await deliver(w, messageId, 1)).toBe('failed');
    expect(calls).toHaveLength(0);
    expect((await rowOf(messageId))?.error_code).toBe('unconfirmed');
  });

  it('a permanent refusal on the send is mapped, with one audit row and no file name in it', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF, { fileName: 'Private.pdf', caption: 'Hush' });
    graph([], { message: () => ok({ error: { code: 131026 } }, 400) });
    expect(await deliver(w, messageId)).toBe('failed');
    expect((await rowOf(messageId))?.error_code).toBe('not_on_whatsapp');
    const a = await db.query<{ meta: unknown }>(
      `select meta from audit_log where action = 'whatsapp.message_failed' and entity_id = $1`,
      [messageId],
    );
    expect(a.rows).toHaveLength(1);
    expect(JSON.stringify(a.rows)).not.toMatch(/Private|Hush/);
  });

  it('the retry audit row names the file type, not the file', async () => {
    const w = await world();
    const { messageId } = await send(w, f.MP4, { fileName: 'Secret.mp4' });
    graph([], { message: () => ok({}, 503) });
    await expect(deliver(w, messageId, 0)).rejects.toThrow();
    expect(await deliver(w, messageId, 3)).toBe('failed');
    await retryWhatsAppMessage(w.staff, w.projectId, messageId, { ...noQueue, now: () => now });
    const a = await db.query<{ meta: Record<string, unknown> }>(
      `select meta from audit_log where action = 'whatsapp.message_sent' and entity_id = $1 order by at`,
      [messageId],
    );
    expect(a.rows.map((r) => r.meta.type)).toEqual(['video', 'video']);
    expect(JSON.stringify(a.rows)).not.toContain('Secret');
  });

  it('the sweep closes a file reply whose job was lost; with the marker it says unconfirmed', async () => {
    const w = await world();
    const lost = await send(w, f.PDF);
    const marked = await send(w, f.PDF);
    await db.query(`update wa_messages set error_code = 'sending' where id = $1`, [
      marked.messageId,
    ]);
    const later = new Date(now.getTime() + STUCK_SEND_AFTER_MS + 60_000);
    await sweepStuckSends({ now: later });
    expect((await rowOf(lost.messageId))?.error_code).toBe('unavailable');
    expect((await rowOf(marked.messageId))?.error_code).toBe('unconfirmed');
  });

  it('a worker without Meta settings leaves the file reply failed with Retry, not pending', async () => {
    const w = await world();
    const { messageId } = await send(w, f.PDF);
    expect(
      await deliverMessage({ messageId, projectId: w.projectId }, 0, { meta: null, ring }),
    ).toBe('not_configured');
    expect(await rowOf(messageId)).toMatchObject({ status: 'failed', error_code: 'unavailable' });
  });
});
