import { and, eq, isNull, or } from 'drizzle-orm';
import { withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { projects } from '../projects/schema.ts';
import type { Counts, ParsedStateSync } from './payload.ts';
import type { RoutedNumber } from './route-number.ts';
import { waPendingNames } from './schema.ts';

// F3b (plan §5.2): `smb_app_state_sync` carries the address book of the WhatsApp Business app. The only thing the CRM takes
// from it is a NAME: filled onto a contact that has none, or remembered until that contact is created by a chat.
// It never creates a contact and never overwrites a name. A removal and everything else is ignored (counted).
// The name is not logged or returned. The project row is locked so a chat being stored in parallel cannot miss the name.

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
    const outcome = await withSystem(number.projectId, async (tx) => {
      await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, number.projectId))
        .for('update');
      const named = await tx
        .update(contacts)
        .set({ name })
        .where(
          and(
            eq(contacts.projectId, number.projectId),
            eq(contacts.phoneE164, c.customerPhone),
            or(isNull(contacts.name), eq(contacts.name, '')),
          ),
        )
        .returning({ id: contacts.id });
      if (named.length > 0) return 'named' as const;
      const [exists] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(eq(contacts.projectId, number.projectId), eq(contacts.phoneE164, c.customerPhone)),
        )
        .limit(1);
      if (exists) return 'ignored' as const; // already has a name
      await tx
        .insert(waPendingNames)
        .values({ projectId: number.projectId, phoneE164: c.customerPhone, name })
        .onConflictDoUpdate({
          target: [waPendingNames.projectId, waPendingNames.phoneE164],
          set: { name },
        });
      return 'pending' as const;
    });
    if (outcome === 'named') bump('state_sync_named');
    else if (outcome === 'pending') bump('state_sync_pending');
    else bump('state_sync_ignored');
    if (outcome !== 'ignored') projectId = number.projectId;
    await heartbeat();
  }
  return { projectId, counts };
}
