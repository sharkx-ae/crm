import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { getTestDbUrl } from '../../src/lib/env.ts';

// Direct inserts for inbox tests. Not a WhatsApp sync: rows are synthetic.
// Phone numbers here are fixture values, never logged by the callers.

export type InboxMessage = {
  id: string;
  direction: 'in' | 'out';
  origin: 'customer' | 'app' | 'history';
  type: 'text' | 'image' | 'audio' | 'video' | 'document' | 'sticker' | 'location' | 'other';
  text: string | null;
  ts: Date;
};

export type InboxChatSeed = {
  projectId: string;
  numberId: string;
  contactId: string;
  conversationId: string;
  phone: string;
  name: string | null;
  messages: InboxMessage[];
};

const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

export function inboxDb(): pg.Client {
  return new pg.Client({ connectionString: getTestDbUrl() });
}

/** A project, a manager and one WhatsApp number. `onboardedAt` defaults to 45 days ago. */
export async function seedInboxProject(
  db: pg.Client,
  opts: { onboardedAt?: Date; health?: string; label?: string } = {},
): Promise<{ projectId: string; userId: string; numberId: string; onboardedAt: Date }> {
  const projectId = randomUUID();
  const userId = randomUUID();
  const numberId = randomUUID();
  const onboardedAt = opts.onboardedAt ?? new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
  await db.query(`insert into projects (id, name) values ($1, $2)`, [
    projectId,
    `Inbox ${projectId.slice(0, 8)}`,
  ]);
  await db.query(
    `insert into users (id, email, name, role, status) values ($1, $2, 'Inbox Staff', 'manager', 'active')`,
    [userId, `inbox-${userId.slice(0, 8)}@test.local`],
  );
  await db.query(
    `insert into wa_numbers (id, project_id, phone_e164, phone_number_id, waba_id, label, health, onboarded_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      numberId,
      projectId,
      `+9714${digits(8)}`,
      `pn-${randomUUID()}`,
      `waba-${randomUUID()}`,
      opts.label ?? 'Main',
      opts.health ?? 'connected',
      onboardedAt,
    ],
  );
  return { projectId, userId, numberId, onboardedAt };
}

/** One contact, one conversation and the messages given, oldest first. Sets last_* from those messages. */
export async function seedInboxChat(
  db: pg.Client,
  projectId: string,
  numberId: string,
  input: {
    name?: string | null;
    phone?: string;
    messages: Array<Omit<InboxMessage, 'id'> & { id?: string }>;
    lead?: { status: 'new' | 'mql' | 'sql' | 'not_qualified'; isTest?: boolean } | null;
    readBy?: { userId: string; lastReadAt: Date };
  },
): Promise<InboxChatSeed> {
  const contactId = randomUUID();
  const conversationId = randomUUID();
  const phone = input.phone ?? `+9715${digits(8)}`;
  const name = input.name === undefined ? 'Contact' : input.name;
  await db.query(
    `insert into contacts (id, project_id, name, phone_e164) values ($1, $2, $3, $4)`,
    [contactId, projectId, name, phone],
  );
  const messages: InboxMessage[] = input.messages.map((m) => ({ ...m, id: m.id ?? randomUUID() }));
  const inbound = messages.filter((m) => m.direction === 'in').map((m) => m.ts.getTime());
  const outbound = messages.filter((m) => m.direction === 'out').map((m) => m.ts.getTime());
  const all = messages.map((m) => m.ts.getTime());
  const max = (xs: number[]) => (xs.length ? new Date(Math.max(...xs)) : null);
  await db.query(
    `insert into wa_conversations
       (id, project_id, number_id, contact_id, last_message_at, last_inbound_at, last_outbound_at)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [conversationId, projectId, numberId, contactId, max(all), max(inbound), max(outbound)],
  );
  for (const m of messages) {
    await db.query(
      `insert into wa_messages
         (id, project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        m.id,
        projectId,
        conversationId,
        `wamid.${m.id}`,
        m.direction,
        m.origin,
        m.type,
        m.text,
        m.ts,
      ],
    );
  }
  if (input.lead) {
    await db.query(
      `insert into leads (project_id, contact_id, source, status, is_test) values ($1, $2, 'whatsapp', $3, $4)`,
      [projectId, contactId, input.lead.status, input.lead.isTest ?? false],
    );
  }
  if (input.readBy) {
    await db.query(
      `insert into wa_conversation_reads (project_id, conversation_id, user_id, last_read_at)
       values ($1, $2, $3, $4)`,
      [projectId, conversationId, input.readBy.userId, input.readBy.lastReadAt],
    );
  }
  return { projectId, numberId, contactId, conversationId, phone, name, messages };
}

/**
 * 10 000 conversations, 20 messages each, for the plan test. Inserts as the table owner.
 * Returns nothing about message text. Caller must `delete from projects where id = $project`.
 */
export async function seedInboxVolume(
  db: pg.Client,
  projectId: string,
  numberId: string,
  count = 10_000,
): Promise<void> {
  await db.query(
    `insert into contacts (project_id, name, phone_e164)
     select $1, 'Contact ' || g, '+9715' || lpad(g::text, 8, '0')
     from generate_series(1, $2::int) g`,
    [projectId, count],
  );
  await db.query(
    `insert into wa_conversations
       (project_id, number_id, contact_id, last_message_at, last_inbound_at, last_outbound_at)
     select $1, $2, c.id,
            now() - (row_number() over (order by c.id) || ' seconds')::interval,
            now() - (row_number() over (order by c.id) || ' seconds')::interval,
            now() - ((row_number() over (order by c.id) + 30) || ' seconds')::interval
     from contacts c
     where c.project_id = $1`,
    [projectId, numberId],
  );
  await db.query(
    `insert into wa_messages
       (project_id, conversation_id, wa_message_id, direction, origin, type, text, ts)
     select c.project_id, c.id, c.id::text || '-' || g,
            (case when g % 5 = 0 then 'out' else 'in' end)::direction,
            'customer'::message_origin, 'text'::message_type,
            case when g = 1 then 'needleword ' || c.id::text else 'hello ' || g::text end,
            c.last_message_at - ((20 - g) || ' minutes')::interval
     from wa_conversations c
     cross join generate_series(1, 20) g
     where c.project_id = $1`,
    [projectId],
  );
  await db.query(
    `analyze wa_conversations, wa_messages, wa_numbers, contacts, wa_conversation_reads`,
  );
}
