import { sql } from 'drizzle-orm';
import { waMessages, waNumbers } from '../../modules/whatsapp/schema.ts';
import type { Tx } from '../index.ts';

const DAY = 24 * 60 * 60 * 1000;

// Demo chats only. Message ids start with `seed-inbox-` and nothing here talks to WhatsApp.
export async function seedInbox(
  tx: Tx,
  input: { projectId: string; numberIds: string[]; now: Date },
): Promise<void> {
  const onboardedAt = new Date(input.now.getTime() - 45 * DAY);
  if (input.numberIds.length > 0) {
    const ids = sql.join(
      input.numberIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    await tx.execute(sql`
      update wa_numbers
      set onboarded_at = ${onboardedAt}
      where id in (${ids})`);
  }
  await tx.execute(sql`
    update wa_conversations c
    set last_inbound_at = (
          select max(m.ts) from wa_messages m
          where m.conversation_id = c.id and m.direction = 'in'
        ),
        last_outbound_at = (
          select max(m.ts) from wa_messages m
          where m.conversation_id = c.id and m.direction = 'out'
        )
    where c.project_id = ${input.projectId}::uuid`);

  const phone = brokenPhone(input.projectId);
  await tx.insert(waNumbers).values({
    projectId: input.projectId,
    phoneE164: phone,
    phoneNumberId: `pn-seed-${input.projectId}`,
    wabaId: `waba-seed-${input.projectId}`,
    label: 'Old line',
    health: 'broken',
    onboardedAt,
  });

  const [chat] = (
    await tx.execute<{ id: string; earliest: Date | string }>(sql`
      select c.id, (select min(m.ts) from wa_messages m where m.conversation_id = c.id) as earliest
      from wa_conversations c
      where c.project_id = ${input.projectId}::uuid
      order by c.created_at, c.id
      limit 1`)
  ).rows;
  if (!chat?.earliest) return;

  const start = new Date(chat.earliest).getTime();
  const rows = Array.from({ length: 60 }, (_, i) => {
    const arabic = i === 0;
    const image = i === 1;
    return {
      projectId: input.projectId,
      conversationId: chat.id,
      waMessageId: `seed-inbox-${input.projectId}-${i}`,
      direction: 'in' as const,
      origin: 'history' as const,
      type: image ? ('image' as const) : ('text' as const),
      text: arabic ? 'مرحبا، أريد موعداً' : image ? null : `Earlier note ${i}`,
      ts: new Date(start - (i + 1) * 60_000),
    };
  });
  await tx.insert(waMessages).values(rows);
}

function brokenPhone(projectId: string): string {
  let n = 0;
  for (const ch of projectId) n = (n * 33 + ch.charCodeAt(0)) >>> 0;
  return `+97158${String(n % 10_000_000).padStart(7, '0')}`;
}
