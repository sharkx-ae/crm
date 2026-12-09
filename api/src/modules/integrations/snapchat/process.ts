import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../../../lib/errors/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { ingestLead } from '../../leads/index.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog, WebhookEvent } from '../_shared/adapter.ts';
import { touchLastData } from '../_shared/leads.ts';
import { collapseName } from '../_shared/names.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { integrations } from '../hub/schema.ts';
import { FORM_PREFIX, TEST_LEAD_FIELD } from './webhook.ts';

// F9b · one stored Snapchat delivery → `ingestLead` (source `snapchat`). The webhook body is the lead: Snap's guide
// has no call that reads one lead back. Idempotent on `(project, source, lead id)`. A form that is not connected is
// `unrouted` and the row is closed, so a later reconnect does not replay it.

const text = z.string().optional();
const delivery = z.object({
  form_id: z.string().min(1),
  lead_id: z.string().min(1),
  create_time: z.union([z.string(), z.number()]).optional(),
  campaign_id: text,
  campaign_name: text,
  ad_id: text,
  first_name: text,
  last_name: text,
  email: text,
  phone_number: text,
  postal_code: text,
  birthday: text,
  job_title: text,
  company_name: text,
  address_line_1: text,
  address_line_2: text,
  address_level_1: text,
  address_level_2: text,
  custom_field_1: text,
  custom_field_2: text,
  custom_field_3: text,
  custom_field_4: text,
  custom_field_5: text,
  custom_field_6: text,
  custom_field_7: text,
  custom_field_8: text,
  consent_1: text,
  consent_2: text,
  lead_preferred_status: text,
  /**
   * ⚑9 Not in Snap's example. Only a boolean true is a test lead. A missing value, or any non-boolean, stays a real
   * lead and does not fail the delivery.
   */
  [TEST_LEAD_FIELD]: z.unknown().optional(),
});

/** Webhook answer name → the key the form's default mapping uses. */
const NAMED: Record<string, string> = {
  email: 'EMAIL',
  phone_number: 'PHONE_NUMBER',
  postal_code: 'POSTAL_CODE',
  birthday: 'BIRTHDAY_DATE',
  job_title: 'JOB_TITLE',
  company_name: 'COMPANY_NAME',
  address_line_1: 'address_line_1',
  address_line_2: 'address_line_2',
  address_level_1: 'address_level_1',
  address_level_2: 'address_level_2',
  custom_field_1: 'custom_field_1',
  custom_field_2: 'custom_field_2',
  custom_field_3: 'custom_field_3',
  custom_field_4: 'custom_field_4',
  custom_field_5: 'custom_field_5',
  custom_field_6: 'custom_field_6',
  custom_field_7: 'custom_field_7',
  custom_field_8: 'custom_field_8',
  consent_1: 'consent_1',
  consent_2: 'consent_2',
  lead_preferred_status: 'lead_preferred_status',
};

/** Snap's `create_time`: millisecond unix (the guide) or an ISO instant (the documented test dummy). Unreadable → now. */
export function receivedAtOf(
  createTime: string | number | undefined,
  fallback: Date = new Date(),
): string {
  if (
    typeof createTime === 'number' ||
    (typeof createTime === 'string' && /^\d+$/.test(createTime.trim()))
  ) {
    const n = typeof createTime === 'number' ? createTime : Number(createTime);
    const ms = n > 1e12 ? n : n * 1000;
    return new Date(Number.isFinite(ms) ? ms : fallback.getTime()).toISOString();
  }
  if (typeof createTime === 'string' && createTime.trim() !== '') {
    const ms = Date.parse(createTime.trim());
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return fallback.toISOString();
}

const isPermanent = (err: unknown): boolean =>
  err instanceof z.ZodError ||
  err instanceof SyntaxError ||
  (err instanceof AppError && err.code === 'VALIDATION');

/**
 * One stored delivery. A form nobody has connected, or a form that was disconnected, is `unrouted`: the dispatcher
 * closes the row, so the sweep does not replay it after the form is connected again. Status `broken` still routes.
 * A Snap outage must not close the row and drop the lead for good.
 */
export async function snapchatProcessEvent(
  event: WebhookEvent,
  _cfg: ConnectConfig,
  log: AdapterLog,
): Promise<{ note: string | null }> {
  const parsed = delivery.safeParse(event.payload);
  if (!parsed.success) return { note: 'bad_envelope' };
  const lead = parsed.data;
  const external = `${FORM_PREFIX}${lead.form_id}`;
  const found = await withSystem(null, async (tx) => {
    const [row] = await tx
      .select({ projectId: leadForms.projectId, integrationId: leadForms.integrationId })
      .from(leadForms)
      .where(eq(leadForms.externalFormId, external));
    return row;
  });
  const route =
    found &&
    (await withSystem(found.projectId, async (tx) => {
      const [i] = await tx
        .select({ platform: integrations.platform, status: integrations.status })
        .from(integrations)
        .where(eq(integrations.id, found.integrationId));
      return i?.platform === 'snapchat' && i.status !== 'not_connected' ? found : undefined;
    }));
  if (!route) return { note: 'unrouted' };

  const fields: { name: string; value: string }[] = [];
  if (lead.first_name?.trim()) fields.push({ name: 'FIRST_NAME', value: lead.first_name });
  if (lead.last_name?.trim()) fields.push({ name: 'LAST_NAME', value: lead.last_name });
  for (const [from, key] of Object.entries(NAMED)) {
    const value = lead[from as keyof typeof lead];
    if (typeof value === 'string' && value.trim() !== '') fields.push({ name: key, value });
  }
  const answers: Record<string, string> = {};
  for (const f of collapseName(fields)) if (f.value.trim() !== '') answers[f.name] = f.value;
  const campaign = lead.campaign_name ?? lead.campaign_id;

  try {
    const out = await ingestLead({
      projectId: route.projectId,
      source: 'snapchat',
      externalId: lead.lead_id,
      formId: external,
      ...(campaign ? { campaign } : {}),
      answers,
      ...(lead.ad_id ? { attribution: { adId: lead.ad_id } } : {}),
      receivedAt: receivedAtOf(lead.create_time),
      isTest: lead.is_test === true,
    });
    if (out.created) await touchLastData(route.projectId, route.integrationId);
  } catch (err) {
    if (!isPermanent(err)) throw err;
    log.warn(
      { route: 'snapchat.webhook', errorName: (err as Error).name },
      'snapchat lead skipped',
    );
    return { note: 'item_error' };
  }
  return { note: null };
}
