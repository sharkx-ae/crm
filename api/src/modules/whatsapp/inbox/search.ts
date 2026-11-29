import { type SQL, sql } from 'drizzle-orm';
import { likePattern, phoneDigits } from '../../leads/index.ts';

// Name always. Phone when the term has at least 3 digits (leading 0 / 00 dropped, same rule as Leads).
// Message text only from 3 characters. `%`, `_` and `\` mean themselves.

export type SearchShape = { pattern: string; phone: string | null; text: boolean };

export function searchShape(q: string): SearchShape {
  return { pattern: likePattern(q), phone: phoneDigits(q), text: q.length >= 3 };
}

export function searchConditions(q: string): SQL {
  const shape = searchShape(q);
  const arms: SQL[] = [sql`ct.name ilike ${shape.pattern} escape '\\'`];
  if (shape.phone) arms.push(sql`ct.phone_e164 like ${`%${shape.phone}%`}`);
  if (shape.text) {
    arms.push(sql`exists (
      select 1 from wa_messages m
      where m.conversation_id = c.id and m.text ilike ${shape.pattern} escape '\\'
    )`);
  }
  return sql`(${sql.join(arms, sql` or `)})`;
}
