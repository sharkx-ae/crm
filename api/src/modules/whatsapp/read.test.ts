import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { seedUser } from '../../../tests/helpers/http.ts';
import type { RecordMessageInput } from '../../contracts/functions.ts';
import {
  waChatMessage,
  waChatSummary,
  waChatsPage,
  waThreadPage,
} from '../../contracts/whatsapp.ts';
import { getPool } from '../../db/index.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { stopQueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { ingestLead } from '../leads/index.ts';
import { leads } from '../leads/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { projects } from '../projects/schema.ts';
import { getThread, listChats, listNumbersWithHealth } from './read.ts';
import { recordMessage } from './record-message.ts';
import { waConversations, waNumbers } from './schema.ts';

const db = rawClient();
beforeAll(() => db.connect());
afterAll(async () => {
  await stopQueue();
  await db.end();
  await getPool().end();
});

type Client = { projectId: string; numberId: string; number2Id: string };
let seq = 0;
const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
const phone = () => `+97150${String(++seq).padStart(7, '0')}`;
const wamid = () => `wamid.RD_${randomUUID()}`;

async function newClient(): Promise<Client> {
  const projectId = randomUUID();
  return withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Read ${projectId}`, city: 'Dubai' });
    await tx
      .insert(pipelineStages)
      .values(['New', 'Contacted'].map((name, i) => ({ projectId, name, position: i + 1 })));
    const numbers = await tx
      .insert(waNumbers)
      .values(
        [1, 2].map(() => ({
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: `pn-${randomUUID()}`,
          wabaId: `waba-${randomUUID()}`,
        })),
      )
      .returning({ id: waNumbers.id });
    return { projectId, numberId: numbers[0]?.id ?? '', number2Id: numbers[1]?.id ?? '' };
  });
}

const clientSession = (
  user: { id: string; name: string; email: string },
  projectId: string,
): ResolvedSession => ({
  userId: user.id,
  role: 'client',
  projectIds: [projectId],
  locale: 'en',
  stage: 'active',
  sessionId: randomUUID(),
  name: user.name,
  email: user.email,
});

async function say(
  c: Client,
  over: Partial<RecordMessageInput>,
  name?: string,
): Promise<string | null> {
  const out = await recordMessage(
    {
      projectId: c.projectId,
      numberId: c.numberId,
      waMessageId: wamid(),
      direction: 'in',
      customerPhone: phone(),
      ts: '2026-06-01T10:00:00.000Z',
      type: 'text',
      text: 'hello',
      origin: 'history',
      ...over,
    },
    { contactName: name ?? null },
  );
  return out.leadId;
}

const FORBIDDEN = [
  'ownerId',
  'stageId',
  'notes',
  'wamid',
  'wabaId',
  'phoneNumberId',
  'waMessageId',
];

describe('chat reads', () => {
  it('stays client-safe: no chat has a lead, a broken number stays readable', async () => {
    const a = await newClient();
    const b = await newClient();
    const user = await seedUser({ role: 'client', projectId: a.projectId });
    const session = clientSession(user, a.projectId);

    const historyPhone = phone();
    const livePhone = phone();
    const historyLead = await say(
      a,
      {
        customerPhone: historyPhone,
        origin: 'history',
        text: 'Hello from history',
        ts: '2026-06-01T10:00:00.000Z',
      },
      'Layla Hassan',
    );
    await say(
      a,
      {
        customerPhone: historyPhone,
        origin: 'history',
        type: 'image',
        text: 'A photo of the villa',
        ts: '2026-06-01T11:00:00.000Z',
      },
      'Layla Hassan',
    );
    const liveLead = await say(
      a,
      {
        customerPhone: livePhone,
        origin: 'customer',
        text: 'I want a viewing',
        ts: '2026-06-02T10:00:00.000Z',
      },
      'Omar Saleh',
    );
    await say(a, {
      customerPhone: livePhone,
      origin: 'app',
      direction: 'out',
      text: 'We can do Thursday',
      ts: '2026-06-02T12:00:00.000Z',
    });
    await say(b, { origin: 'history', text: 'Secret other client' }, 'Other Person');

    expect(historyLead).toBeNull();
    expect(liveLead).toBeNull(); // a chat is not a lead

    const page = await listChats(session, a.projectId, { limit: 20 });
    expect(waChatsPage.parse(page)).toEqual(page);
    const raw = JSON.stringify(page);
    for (const key of FORBIDDEN) expect(raw, key).not.toContain(key);
    for (const chat of page.chats) {
      expect(waChatSummary.safeParse({ ...chat, ownerId: randomUUID() }).success).toBe(false);
    }
    expect(page.chats).toHaveLength(2);

    // A history import does not write the profile name (only a live customer message does). State sync fills it later.
    const history = page.chats.find((c) => c.contactPhone === historyPhone);
    const live = page.chats.find((c) => c.contactName === 'Omar Saleh');
    expect(history?.contactName).toBeNull();
    expect(history?.lead).toBeNull();
    expect(history?.lastType).toBe('image');
    expect(history?.lastPreview).toBeNull();
    expect(live?.lead).toBeNull();
    expect(live?.lastPreview).toBe('We can do Thursday');
    expect(live?.lastType).toBe('text');

    await withSystem(a.projectId, (tx) =>
      tx.update(contacts).set({ name: 'Layla Hassan' }).where(eq(contacts.phoneE164, historyPhone)),
    );
    const unread = await listChats(session, a.projectId, { limit: 20, unreadOnly: true });
    expect(unread.chats.map((c) => c.contactName)).toEqual(['Layla Hassan']);
    const byName = await listChats(session, a.projectId, { limit: 20, search: 'layla' });
    expect(byName.chats.map((c) => c.contactName)).toEqual(['Layla Hassan']);
    const byPhone = await listChats(session, a.projectId, { limit: 20, search: livePhone });
    expect(byPhone.chats.map((c) => c.contactName)).toEqual(['Omar Saleh']);
    const otherNumber = await listChats(session, a.projectId, {
      limit: 20,
      numberId: a.number2Id,
    });
    expect(otherNumber.chats).toEqual([]);

    const thread = await getThread(session, history?.conversationId ?? '', { limit: 1 });
    expect(waThreadPage.parse(thread)).toEqual(thread);
    expect(thread.messages).toHaveLength(1);
    expect(thread.messages[0]).toMatchObject({
      type: 'image',
      text: 'A photo of the villa',
      origin: 'history',
    });
    expect(waChatMessage.safeParse({ ...thread.messages[0], waMessageId: 'wamid.x' }).success).toBe(
      false,
    );
    const older = await getThread(session, history?.conversationId ?? '', {
      limit: 10,
      before: thread.nextCursor ?? '',
    });
    expect(older.messages.map((m) => m.text)).toEqual(['Hello from history']);
    expect(older.nextCursor).toBeNull();

    // Once a person (or another source) opens a lead for the contact, the chat carries it; closing it drops it again.
    const opened = await ingestLead({
      projectId: a.projectId,
      source: 'website',
      externalId: randomUUID(),
      phone: livePhone,
      answers: {},
      receivedAt: new Date().toISOString(),
    });
    const withLead = await listChats(session, a.projectId, { limit: 20 });
    expect(withLead.chats.find((c) => c.contactName === 'Omar Saleh')?.lead).toEqual({
      id: opened.leadId,
      status: 'new',
    });
    await withSystem(a.projectId, (tx) =>
      tx.update(leads).set({ status: 'not_qualified' }).where(eq(leads.id, opened.leadId)),
    );
    const closed = await listChats(session, a.projectId, { limit: 20 });
    expect(closed.chats.find((c) => c.contactName === 'Omar Saleh')?.lead).toBeNull();

    await withSystem(a.projectId, (tx) =>
      tx
        .update(waNumbers)
        .set({ health: 'broken', healthReason: 'permission_removed' })
        .where(eq(waNumbers.id, a.numberId)),
    );
    const broken = await listChats(session, a.projectId, { limit: 20 });
    expect(broken.chats.find((c) => c.contactName === 'Layla Hassan')?.numberHealth).toBe('broken');
    const still = await getThread(session, history?.conversationId ?? '', { limit: 10 });
    expect(still.messages.map((m) => m.text)).toEqual([
      'A photo of the villa',
      'Hello from history',
    ]);
    const numbers = await listNumbersWithHealth(session, a.projectId);
    expect(numbers.find((n) => n.id === a.numberId)).toMatchObject({
      health: 'broken',
      healthReason: 'permission_removed',
      needsReconnect: true,
    });
    expect(numbers.find((n) => n.id === a.number2Id)?.needsReconnect).toBe(false);

    const [hidden] = await withSystem(b.projectId, (tx) =>
      tx.select({ id: waConversations.id }).from(waConversations).limit(1),
    );
    await expect(listChats(session, b.projectId, { limit: 20 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      getThread(session, hidden?.id ?? randomUUID(), { limit: 10 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      listChats(session, a.projectId, { limit: 20, cursor: 'not-a-cursor' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('pages stably when several chats share a last-message time', async () => {
    const c = await newClient();
    const user = await seedUser({ role: 'client', projectId: c.projectId });
    const session = clientSession(user, c.projectId);
    const tied = '2026-07-01T09:00:00.000Z';
    await say(c, { origin: 'history', ts: '2026-07-02T09:00:00.000Z', text: 'later' }, 'Later');
    await say(c, { origin: 'history', ts: tied, text: 'one' }, 'One');
    await say(c, { origin: 'history', ts: tied, text: 'two' }, 'Two');
    await say(c, { origin: 'history', ts: tied, text: 'three' }, 'Three');

    const all = await listChats(session, c.projectId, { limit: 10 });
    expect(all.chats[0]?.lastPreview).toBe('later');
    expect(all.nextCursor).toBeNull();
    const tiedIds = all.chats.slice(1).map((row) => row.conversationId);
    expect(tiedIds).toEqual([...tiedIds].sort((x, y) => (x < y ? 1 : -1)));

    const walked: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await listChats(session, c.projectId, { limit: 1, cursor });
      expect(page.chats).toHaveLength(1);
      const id = page.chats[0]?.conversationId ?? '';
      walked.push(id);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(walked).toEqual(all.chats.map((row) => row.conversationId));
  });
});
