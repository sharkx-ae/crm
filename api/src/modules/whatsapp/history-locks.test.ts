import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import { newWaClient } from '../../../tests/helpers/wa-client.ts';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { recordMessageTx } from './record-message.ts';
import { setSyncState } from './sync-state.ts';

// Production, 2026-12-24: storing a chat takes a KEY SHARE lock on its number (the foreign key of wa_conversations). Two
// history transactions of one number then both asked for FOR UPDATE on that row and deadlocked. The number's writers take
// FOR NO KEY UPDATE, which does not conflict with KEY SHARE.
const raw = rawClient();
beforeAll(() => raw.connect());
afterAll(async () => {
  await raw.end();
  await getPool().end();
});

describe('two history transactions of one number', () => {
  it('both commit when each has stored a chat before either moves the progress', async () => {
    const c = await newWaClient();
    let arrived = 0;
    let open: () => void = () => undefined;
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    const thread = (customer: number, pct: number) =>
      withSystem(c.projectId, async (tx) => {
        await tx.execute(sql`select set_config('statement_timeout', '8000ms', true)`);
        await recordMessageTx(
          tx,
          {
            projectId: c.projectId,
            numberId: c.numberId,
            waMessageId: `wamid.LOCK_${c.numberId}_${customer}`,
            direction: 'in',
            customerPhone: `+97150000000${customer}`,
            ts: '2026-12-01T10:00:00.000Z',
            type: 'text',
            text: 'hello',
            origin: 'history',
          },
          {},
        );
        if (++arrived === 2) open();
        await both; // both now hold the foreign-key lock on the number
        await setSyncState(tx, c.projectId, c.numberId, { to: 'syncing', pct, chunk: true });
      });
    const out = await Promise.allSettled([thread(1, 40), thread(2, 60)]);
    expect(out.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    const { rows } = await raw.query<{ sync_state: string; sync_pct: number }>(
      'select sync_state, sync_pct from wa_numbers where id = $1',
      [c.numberId],
    );
    expect(rows[0]).toEqual({ sync_state: 'syncing', sync_pct: 60 });
  });
});
