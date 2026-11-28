import { and, eq, isNull, or } from 'drizzle-orm';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import type { Counts, ParsedStateSync } from './payload.ts';
import type { RoutedNumber } from './route-number.ts';

// F3b (plan §5.2): `smb_app_state_sync` carries the address book of the WhatsApp Business app. The only thing the CRM takes
// from it is a NAME for a contact it already has and that has none: matched by E.164, never created, never overwritten.
// A removal, an unknown contact and everything else is ignored (counted). The name is not logged or returned.

export type StateSyncResult = { projectId: string | null; counts: Counts };

export async function applyStateSync(
  number: RoutedNumber,
  parsed: ParsedStateSync,
  heartbeat: () => Promise<void>,
): Promise<StateSyncResult> {
  const counts: Counts = {};
  const bump = (key: string, n = 1): void => {
    if (n > 0) counts[key] = (counts[key] ?? 0) + n;
  };
  let projectId: string | null = null;
  for (const c of parsed.contacts) {
    if (c.action !== 'add' || !c.name) {
      bump('state_sync_ignored');
      continue;
    }
    const name = c.name;
    const named = await withSystem(number.projectId, (tx) =>
      tx
        .update(contacts)
        .set({ name })
        .where(
          and(
            eq(contacts.projectId, number.projectId),
            eq(contacts.phoneE164, c.customerPhone),
            or(isNull(contacts.name), eq(contacts.name, '')),
          ),
        )
        .returning({ id: contacts.id }),
    );
    if (named.length > 0) {
      bump('state_sync_named');
      projectId = number.projectId;
    } else {
      bump('state_sync_ignored'); // not a contact of ours, or it already has a name
    }
    await heartbeat();
  }
  return { projectId, counts };
}
