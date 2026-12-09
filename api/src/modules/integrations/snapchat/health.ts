import { and, eq, like } from 'drizzle-orm';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterHealth } from '../_shared/adapter.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { getToken } from '../connect/store.ts';
import { FORM_PREFIX, webhookRef } from './webhook.ts';

/** `integrations.note` when a chosen form has no sealed webhook secret. The card explains it. */
export const NOTE_WEBHOOK_MISSING = 'snapchat_webhook_missing';

type HealthFn = (
  ref: { projectId: string; integrationId: string },
  cfg: ConnectConfig,
  now?: Date,
) => Promise<AdapterHealth>;

/**
 * The shared read, plus: a connection that has forms but no webhook secret asks for attention. A missing secret means
 * Snap is not sending those leads. Broken and not-connected win over this.
 */
export async function snapchatHealth(
  base: HealthFn,
  ref: { projectId: string; integrationId: string },
  cfg: ConnectConfig,
  now?: Date,
): Promise<AdapterHealth> {
  const read = await base(ref, cfg, now);
  if (read.status === 'broken' || read.status === 'not_connected') return read;
  const ring = cfg.ring;
  if (!ring) return read;
  const missing = await withSystem(ref.projectId, async (tx) => {
    const forms = await tx
      .select({ externalFormId: leadForms.externalFormId })
      .from(leadForms)
      .where(
        and(
          eq(leadForms.integrationId, ref.integrationId),
          like(leadForms.externalFormId, `${FORM_PREFIX}%`),
        ),
      );
    for (const form of forms) {
      const formId = form.externalFormId.slice(FORM_PREFIX.length);
      const tok = await getToken(tx, ring, {
        projectId: ref.projectId,
        integrationId: ref.integrationId,
        accountRef: webhookRef(formId),
      });
      if (!tok) return true;
    }
    return false;
  });
  if (missing) return { status: 'needs_attention', note: NOTE_WEBHOOK_MISSING };
  return read;
}
