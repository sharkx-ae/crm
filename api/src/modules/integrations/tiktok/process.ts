import { and, eq, like } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../../../lib/errors/index.ts';
import { emitChange, withSystem } from '../../../lib/tenant/index.ts';
import { ingestLead } from '../../leads/index.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog, WebhookEvent } from '../_shared/adapter.ts';
import { isQuietNote } from '../_shared/health.ts';
import { markBroken, touchLastData } from '../_shared/leads.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { getToken } from '../connect/store.ts';
import { integrations } from '../hub/schema.ts';
import {
  createTimeMs,
  downloadLeads,
  getLead,
  isTransient,
  TiktokError,
  type TiktokLead,
} from './api.ts';
import { OAUTH_REF, openSecret, TIKTOK_FORM_PREFIX, tiktokFormId } from './service.ts';

// F9a · TikTok leads → `ingestLead` (source `tiktok`), from the webhook (`processEvent`) and from the poll (`poll`). Both
// end in `processTiktokLead`, which is idempotent on `(project, source, lead id)`, so a lead that arrives by webhook and
// again by poll is one lead. See docs/specs/F9a-technical-plan.md §4.4 and §4.5. The log carries integer counts only.

type Log = AdapterLog;

/** `integrations.note` for a token TikTok refused: the card says Reconnect. */
export const NOTE_ACCESS = 'tiktok_access';

/** `integrations.note` when one form's file was a zip (over 10MB) and was not read. */
export const NOTE_ZIP = 'zip_skipped';

/** Poll window (plan D4): leads created in the last 48 hours, never before the connection existed. */
export const POLL_WINDOW_MS = 48 * 3_600_000;

// ---- one lead --------------------------------------------------------------------------------------------------------

/**
 * TikTok's `create_time` as an ISO instant. The lead webhook documents unix seconds. The download file documents
 * `YYYY-MM-DD HH:MM:SS(UTC+00:00)` and says the file is UTC+0, so a string with no zone is UTC. Unreadable → `fallback`.
 */
export function receivedAtOf(
  createTime: string | number | null,
  fallback: Date = new Date(),
): string {
  const ms = createTimeMs(createTime);
  return new Date(ms ?? fallback.getTime()).toISOString();
}

/** One lead → `ingestLead`, then (when it is new) the hub's "last lead" time. The answers are keyed by question; the form's mapping decides name, phone, email. */
export async function processTiktokLead(o: {
  projectId: string;
  integrationId: string;
  lead: TiktokLead;
}): Promise<{ created: boolean }> {
  const { projectId, integrationId, lead } = o;
  const answers: Record<string, string> = {};
  for (const f of lead.fields) if (f.value.trim() !== '') answers[f.name] = f.value;
  const out = await ingestLead({
    projectId,
    source: 'tiktok',
    externalId: lead.id,
    formId: tiktokFormId(lead.formId),
    ...((lead.campaignName ?? lead.campaignId)
      ? { campaign: (lead.campaignName ?? lead.campaignId) as string }
      : {}),
    answers,
    ...(lead.adId ? { attribution: { adId: lead.adId } } : {}),
    receivedAt: receivedAtOf(lead.createTime),
    isTest: lead.isTest,
  });
  // The hub's "last lead" time moves for a NEW lead only: the poll reads the same 48 hours again every 15 minutes, and a
  // lead seen again is not data arriving.
  if (out.created) await touchLastData(projectId, integrationId);
  return { created: out.created };
}

/**
 * A problem with one item that no retry can fix (a lead the ingest refuses, an unreadable stored token). Anything else
 * (database, network, queue) is transient and still throws, so the whole delivery is retried and nothing is lost.
 */
const isPermanent = (err: unknown): boolean =>
  err instanceof z.ZodError ||
  err instanceof SyntaxError ||
  (err instanceof AppError && err.code === 'VALIDATION');

type Skips = Record<string, number>;
const skipper = (skipped: Skips) => (why: string) => {
  skipped[why] = (skipped[why] ?? 0) + 1;
};
const noteOf = (skipped: Skips): string | null => {
  const parts = Object.entries(skipped).map(([k, n]) => `${k}:${n}`);
  return parts.length > 0 ? parts.join(',') : null;
};

/** What a TikTok refusal means for one item. Returns the skip reason; throws what the queue should retry. */
async function skipReasonOf(
  err: unknown,
  projectId: string,
  integrationId: string,
  log: Log,
  route: string,
): Promise<string> {
  if (err instanceof TiktokError) {
    if (isTransient(err)) throw err; // retry later, never a lost lead
    if (err.kind === 'auth') {
      await markBroken(projectId, integrationId, NOTE_ACCESS);
      return NOTE_ACCESS;
    }
    log.warn({ route, kind: err.kind, code: err.code }, 'tiktok lead not retrievable');
    return err.kind === 'permission' ? 'leads_permission' : 'lead_gone';
  }
  if (!isPermanent(err)) throw err;
  log.warn({ route, errorName: (err as Error).name }, 'tiktok lead item skipped');
  return 'item_error';
}

// ---- 1. webhook ------------------------------------------------------------------------------------------------------

const id = z.union([z.string().min(1), z.number()]).transform(String);
type HookLead = { leadId: string; formId: string | null };
/** The shape our fixtures recorded before the subscription docs were checked. Only the ids are read. */
const hookLead = z
  .object({
    lead_id: id,
    form_id: id.optional(),
    page_id: id.optional(),
  })
  .transform(
    (l): HookLead => ({
      leadId: l.lead_id,
      formId: l.form_id ?? l.page_id ?? null,
    }),
  );
/**
 * The lead webhook for `subscribe_entity: LEAD` (Subscribe to leads): `entry[]` with `id` and `page_id`.
 * `changes` is the answers. They are not read and are not copied onto a lead. The signature scheme for this product is not in that page
 * (⚑2), so a delivery is never a source of lead content.
 */
const entryLead = z
  .object({
    id,
    page_id: id.optional(),
  })
  .transform(
    (l): HookLead => ({
      leadId: l.id,
      formId: l.page_id ?? null,
    }),
  );
const envelope = z.union([
  hookLead.transform((l) => [l]),
  z.object({ leads: z.array(hookLead) }).transform((e) => e.leads),
  z.object({ entry: z.array(entryLead).min(1) }).transform((e) => e.entry),
]);

/**
 * One stored delivery → leads. The body says which lead and which form. The lead itself is re-read from TikTok
 * with the client's token. A refusal never copies answers out of the body: the 15-minute export is the backup.
 * Transient trouble throws so the queue retries; a lead that is gone, a form nobody connected, or a refused
 * token is counted and skipped, never retried forever.
 */
export async function tiktokProcessEvent(
  event: WebhookEvent,
  cfg: ConnectConfig,
  log: Log,
): Promise<{ note: string | null } | null> {
  const parsed = envelope.safeParse(event.payload);
  if (!parsed.success) return { note: 'bad_envelope' }; // signed, but not a shape we know: closed, not retried
  const ring = cfg.ring;
  if (!ring) throw new AppError('INTERNAL'); // a worker without the key cannot open any token: the queue retries
  const skipped: Skips = {};
  const skip = skipper(skipped);

  for (const item of parsed.data) {
    try {
      if (!item.formId) {
        skip('no_form');
        continue;
      }
      const formId = item.formId;
      const found = await withSystem(null, async (tx) => {
        const [row] = await tx
          .select({ projectId: leadForms.projectId, integrationId: leadForms.integrationId })
          .from(leadForms)
          .where(eq(leadForms.externalFormId, tiktokFormId(formId)));
        return row;
      });
      // Only a TikTok connection can own a TikTok form (checked inside the owning project: integrations are tenant rows).
      const route =
        found &&
        (await withSystem(found.projectId, async (tx) => {
          const [i] = await tx
            .select({ platform: integrations.platform })
            .from(integrations)
            .where(eq(integrations.id, found.integrationId));
          return i?.platform === 'tiktok' ? found : undefined;
        }));
      if (!route) {
        skip('unrouted');
        continue;
      }
      const { projectId, integrationId } = route;
      const secret = await withSystem(projectId, async (tx) => {
        const t = await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF });
        return t ? openSecret(t.value) : null;
      });
      if (!secret?.advertiserId) {
        skip('no_token');
        continue;
      }

      let lead: TiktokLead;
      try {
        lead = await getLead(secret.token, secret.advertiserId, formId, item.leadId);
      } catch (err) {
        // Never the webhook body. A forged or unsigned delivery cannot create a person, and a refused
        // read (the endpoint, a missing lead) does not either. The export task brings the lead in later.
        skip(await skipReasonOf(err, projectId, integrationId, log, 'tiktok.webhook'));
        continue;
      }
      await processTiktokLead({ projectId, integrationId, lead });
    } catch (err) {
      skip(await skipReasonOf(err, '', '', log, 'tiktok.webhook'));
    }
  }
  return { note: noteOf(skipped) };
}

// ---- 2. poll ---------------------------------------------------------------------------------------------------------

/**
 * One poll of one connected integration (job `lead.poll`): the leads of every connected form created in the last 48
 * hours. The webhook is primary; this is the safety net for what it missed (plan D5). Idempotent: a lead seen again is
 * the same lead. Auth refusal marks the connection broken; transient trouble throws so the job is retried.
 */
export async function tiktokPoll(
  projectId: string,
  integrationId: string,
  cfg: ConnectConfig,
  log: Log,
  now: Date = new Date(),
): Promise<{ ingested: number; note: string | null }> {
  const ring = cfg.ring;
  if (!ring) return { ingested: 0, note: 'not_configured' };
  const state = await withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (
      !integration ||
      integration.platform !== 'tiktok' ||
      integration.mode === 'awaiting' ||
      (integration.status !== 'connected' && integration.status !== 'needs_attention')
    ) {
      return null;
    }
    const tok = await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF });
    const forms = await tx
      .select({ externalFormId: leadForms.externalFormId })
      .from(leadForms)
      .where(
        and(
          eq(leadForms.integrationId, integrationId),
          like(leadForms.externalFormId, `${TIKTOK_FORM_PREFIX}%`),
        ),
      );
    return { integration, secret: tok ? openSecret(tok.value) : null, forms };
  });
  const secret = state?.secret;
  const advertiserId = secret?.advertiserId;
  if (!state || !secret || !advertiserId) return { ingested: 0, note: 'not_connected' };
  const { integration, forms } = state;
  const from = new Date(Math.max(now.getTime() - POLL_WINDOW_MS, integration.createdAt.getTime()));

  let ingested = 0;
  let sawZip = false;
  const skipped: Skips = {};
  const skip = skipper(skipped);
  for (const form of forms) {
    const formId = form.externalFormId.slice(TIKTOK_FORM_PREFIX.length);
    let file: Awaited<ReturnType<typeof downloadLeads>>;
    try {
      file = await downloadLeads(secret.token, advertiserId, formId, { from, to: now });
    } catch (err) {
      const why = await skipReasonOf(err, projectId, integrationId, log, 'tiktok.poll');
      skip(why);
      if (why === NOTE_ACCESS) break; // the token is refused for every form: stop
      continue;
    }
    if (file.zip) {
      // One oversized file must not stop the other forms, and must not look like a healthy poll.
      sawZip = true;
      await rememberZip(projectId, integrationId, true);
      skip(NOTE_ZIP);
      continue;
    }
    if (file.droppedRows > 0) skipped.bad_row = (skipped.bad_row ?? 0) + file.droppedRows;
    for (const lead of file.leads) {
      try {
        const out = await processTiktokLead({ projectId, integrationId, lead });
        if (out.created) ingested += 1;
      } catch (err) {
        skip(await skipReasonOf(err, projectId, integrationId, log, 'tiktok.poll'));
      }
    }
  }
  if (!sawZip) await rememberZip(projectId, integrationId, false);
  return { ingested, note: noteOf(skipped) };
}

/**
 * The card for a zip we could not read. A broken token or another note (the webhook refusal) is left as it is.
 * A later poll with no zip clears only this note.
 */
async function rememberZip(projectId: string, integrationId: string, zip: boolean): Promise<void> {
  await withSystem(projectId, async (tx) => {
    const [row] = await tx
      .select({ status: integrations.status, note: integrations.note })
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (!row || row.status === 'broken' || row.status === 'not_connected') return;
    if (zip) {
      // "No leads" is no reason to hide the file we cannot read: it may be why there are none (R20 S3).
      if (row.note !== null && row.note !== NOTE_ZIP && !isQuietNote(row.note)) return;
      if (row.note === NOTE_ZIP && row.status === 'needs_attention') return;
      await tx
        .update(integrations)
        .set({ status: 'needs_attention', note: NOTE_ZIP, updatedAt: new Date() })
        .where(eq(integrations.id, integrationId));
      await emitChange(tx, 'health', projectId, integrationId);
      return;
    }
    if (row.note !== NOTE_ZIP) return;
    await tx
      .update(integrations)
      .set({ status: 'connected', note: null, updatedAt: new Date() })
      .where(eq(integrations.id, integrationId));
    await emitChange(tx, 'health', projectId, integrationId);
  });
}
