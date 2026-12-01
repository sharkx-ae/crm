import { eq, inArray } from 'drizzle-orm';
import { withSystem } from '../../lib/tenant/index.ts';
import { waNumbers } from './schema.ts';

// F3b (plan D3, §4.1): the ONLY place that reads wa_numbers under `withSystem(null)`. A webhook names a phone number or a
// WABA, never a client, so routing it is a cross-project read before any project is known. The system-only SELECT policy
// `wa_numbers_route` (migration 0009) allows exactly this; every write after routing runs under `withSystem(projectId)`.
// tests/security/wa-boundaries.test.ts keeps every other file from doing the same. Nothing here reads a token: the
// table has none.

export type RoutedNumber = {
  numberId: string;
  projectId: string;
  wabaId: string;
  phoneNumberId: string;
  health: (typeof waNumbers.$inferSelect)['health'];
  healthReason: string | null;
  syncState: (typeof waNumbers.$inferSelect)['syncState'];
  onboardedAt: Date;
};

const columns = {
  numberId: waNumbers.id,
  projectId: waNumbers.projectId,
  wabaId: waNumbers.wabaId,
  phoneNumberId: waNumbers.phoneNumberId,
  health: waNumbers.health,
  healthReason: waNumbers.healthReason,
  syncState: waNumbers.syncState,
  onboardedAt: waNumbers.onboardedAt,
} as const;

/** The number a webhook's `metadata.phone_number_id` names (unique), or none. */
export async function routeByPhoneNumberId(phoneNumberId: string): Promise<RoutedNumber[]> {
  return withSystem(null, (tx) =>
    tx.select(columns).from(waNumbers).where(eq(waNumbers.phoneNumberId, phoneNumberId)).limit(2),
  );
}

/** Every number of a WhatsApp Business Account (an `account_update` names the account). */
export async function routeByWaba(wabaId: string): Promise<RoutedNumber[]> {
  return withSystem(null, (tx) =>
    tx.select(columns).from(waNumbers).where(eq(waNumbers.wabaId, wabaId)),
  );
}

/** One number by its own id (the sync job's payload names a number, not a client). */
export async function routeById(numberId: string): Promise<RoutedNumber | null> {
  const rows = await withSystem(null, (tx) =>
    tx.select(columns).from(waNumbers).where(eq(waNumbers.id, numberId)).limit(1),
  );
  return rows[0] ?? null;
}

/** Numbers whose history sync has not finished (`none` or `syncing`): the watchdog's work list. */
export async function routeUnsynced(limit = 500): Promise<RoutedNumber[]> {
  return withSystem(null, (tx) =>
    tx
      .select(columns)
      .from(waNumbers)
      .where(inArray(waNumbers.syncState, ['none', 'syncing']))
      .limit(limit),
  );
}
