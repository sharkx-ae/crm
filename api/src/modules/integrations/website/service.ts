import { and, eq } from 'drizzle-orm';
import type { ConnectStep, FormSnippetResponse } from '../../../contracts/index.ts';
import { randomToken, sha256 } from '../../../lib/crypto/index.ts';
import type { ApiEnv } from '../../../lib/env.ts';
import { AppError, reportError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../../lib/rate-limit/index.ts';
import { type Tx, withSystem, withTenant } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { assertCan, ingestLeadTx } from '../../leads/index.ts';
import { leadForms } from '../../leads/schema.ts';
import { integrations } from '../hub/schema.ts';
import { detectContact, hasContactDetail } from './detect.ts';

// Website forms (F7). The snippet posts to the web app, which forwards here with the internal token.
// Every rejection returns the same `{ ok: true }` the success path returns: no lead, no audit, no key in a log.

export const websiteDescriptor = {
  platform: 'website' as const,
  release: 'live' as const,
  steps: [{ kind: 'snippet', labelKey: 'wizard.step.snippet' }] satisfies ConnectStep[],
};

const MAX_FIELDS = 40;
const MAX_VALUE = 2_000;
// Only the snippet creates this field (data-sharkx-hp). A page field named company_website is a real answer.
const HONEYPOT = 'sharkx_hp';

export type AcceptInput = {
  key: string;
  origin: string | undefined;
  ip: string;
  rawBody: string;
  appEnv: ApiEnv['APP_ENV'];
};

/** Browser Origin, or null when the value is not one (a path, a query, or a bad scheme). */
export function canonicalOrigin(raw: string, appEnv: ApiEnv['APP_ENV']): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const pathless =
    (url.pathname === '/' || url.pathname === '') && url.search === '' && url.hash === '';
  if (!pathless) return null;
  const https = url.protocol === 'https:';
  const httpLocal = appEnv === 'local' && url.protocol === 'http:';
  if (!https && !httpLocal) return null;
  // Browser Origin values omit the default port and any trailing slash.
  return url.origin;
}

function storedOrigins(raw: string[], appEnv: ApiEnv['APP_ENV']): string[] {
  const out: string[] = [];
  for (const item of raw) {
    const origin = canonicalOrigin(item, appEnv);
    if (!origin) {
      throw new AppError('VALIDATION', { details: { reason: 'origin', path: 'origins' } });
    }
    if (!out.includes(origin)) out.push(origin);
  }
  return out;
}

async function ensureWebsiteTx(
  tx: Tx,
  projectId: string,
): Promise<{
  integrationId: string;
  formId: string;
  key: string;
  origins: string[];
  created: boolean;
}> {
  const [existing] = await tx
    .select({
      integrationId: integrations.id,
      formId: leadForms.id,
      key: leadForms.externalFormId,
      origins: leadForms.origins,
    })
    .from(integrations)
    .innerJoin(leadForms, eq(leadForms.integrationId, integrations.id))
    .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'website')));

  if (existing) return { ...existing, created: false };

  const [integration] = await tx
    .insert(integrations)
    .values({
      projectId,
      platform: 'website',
      status: 'not_connected',
      mode: 'live',
    })
    .onConflictDoNothing()
    .returning({ id: integrations.id });

  const integrationId =
    integration?.id ??
    (
      await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'website')))
    )[0]?.id;
  if (!integrationId) throw new AppError('INTERNAL');

  const key = randomToken();
  const [form] = await tx
    .insert(leadForms)
    .values({
      projectId,
      integrationId,
      externalFormId: key,
      name: 'Website',
      mapping: {},
      origins: [],
    })
    .returning({ id: leadForms.id, origins: leadForms.origins });
  if (!form) throw new AppError('INTERNAL');
  return { integrationId, formId: form.id, key, origins: form.origins, created: true };
}

/** One audit row. Creating the key is `keyCreated` on that row, not a second action. */
export async function startWebsite(
  session: ResolvedSession,
  projectId: string,
): Promise<{
  integrationId: string;
  snippet: FormSnippetResponse;
  reconnect: boolean;
  keyCreated: boolean;
}> {
  assertCan(session, 'integration.manage', projectId);
  return withTenant(session, async (tx) => {
    const row = await ensureWebsiteTx(tx, projectId);
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.connect_started',
      projectId,
      entity: 'integration',
      entityId: row.integrationId,
      meta: { platform: 'website', reconnect: !row.created, keyCreated: row.created },
    });
    return {
      integrationId: row.integrationId,
      reconnect: !row.created,
      keyCreated: row.created,
      snippet: {
        formId: row.formId,
        key: row.key,
        origins: row.origins,
        scriptPath: '/forms.js' as const,
      },
    };
  });
}

export async function saveOrigins(
  session: ResolvedSession,
  projectId: string,
  origins: string[],
  appEnv: ApiEnv['APP_ENV'],
): Promise<FormSnippetResponse> {
  assertCan(session, 'integration.manage', projectId);
  const stored = storedOrigins(origins, appEnv);
  return withTenant(session, async (tx) => {
    const row = await ensureWebsiteTx(tx, projectId);
    await tx.update(leadForms).set({ origins: stored }).where(eq(leadForms.id, row.formId));
    await tx
      .update(integrations)
      .set({ status: 'connected', updatedAt: new Date() })
      .where(eq(integrations.id, row.integrationId));
    await audit(tx, {
      actor: actorOf(session),
      action: 'form.origins_saved',
      projectId,
      entity: 'lead_form',
      entityId: row.formId,
      meta: { count: stored.length, connected: true },
    });
    return { formId: row.formId, key: row.key, origins: stored, scriptPath: '/forms.js' };
  });
}

export async function rotateKey(
  session: ResolvedSession,
  projectId: string,
): Promise<FormSnippetResponse> {
  assertCan(session, 'integration.manage', projectId);
  return withTenant(session, async (tx) => {
    const row = await ensureWebsiteTx(tx, projectId);
    const key = randomToken();
    await tx.update(leadForms).set({ externalFormId: key }).where(eq(leadForms.id, row.formId));
    await audit(tx, {
      actor: actorOf(session),
      action: 'form.key_rotated',
      projectId,
      entity: 'lead_form',
      entityId: row.formId,
      meta: { platform: 'website' },
    });
    return { formId: row.formId, key, origins: row.origins, scriptPath: '/forms.js' };
  });
}

const quiet = { ok: true as const };

export function fieldsOf(raw: string): Record<string, string> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > MAX_FIELDS) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (key === 'isTest' || key === HONEYPOT) continue;
    if (typeof value !== 'string') return null;
    const clean = value.replaceAll('\u0000', '');
    if (clean.length > MAX_VALUE || key.length > 200) return null;
    out[key] = clean;
  }
  return out;
}

/**
 * Accept one posted form. Rate-limit, allowlist, honeypot and a bad body all return `{ ok: true }`
 * and store nothing. A real post goes through `ingestLead` (which writes the one audit row).
 */
export async function acceptFormPost(input: AcceptInput): Promise<{ ok: true }> {
  const ipHit = await withSystem(null, (tx) =>
    hit(tx, rateKey('form_ip', input.ip || 'unknown'), rules.formIp),
  );
  if (!ipHit.allowed) return quiet;

  const form = await withSystem(null, async (tx) => {
    const [row] = await tx
      .select({
        projectId: leadForms.projectId,
        origins: leadForms.origins,
        key: leadForms.externalFormId,
      })
      .from(leadForms)
      .where(eq(leadForms.externalFormId, input.key));
    return row ?? null;
  });
  if (!form) return quiet;

  const keyHit = await withSystem(null, (tx) =>
    hit(tx, rateKey('form_key', form.key), rules.formKey),
  );
  if (!keyHit.allowed) return quiet;

  if (!input.origin || !form.origins.includes(input.origin)) return quiet;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(input.rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return quiet;
    body = parsed as Record<string, unknown>;
  } catch {
    return quiet;
  }
  const honeypot = body[HONEYPOT];
  if (typeof honeypot === 'string' && honeypot.trim() !== '') return quiet;

  const answers = fieldsOf(input.rawBody);
  if (!answers) return quiet;
  // An empty form submit (the site's own validation rejected it, but the browser's submit event still fired) is not a lead.
  if (!hasContactDetail(answers)) return quiet;

  const attribution = {
    ...(answers.utm_source ? { utm_source: answers.utm_source } : {}),
    ...(answers.utm_medium ? { utm_medium: answers.utm_medium } : {}),
    ...(answers.utm_campaign ? { utm_campaign: answers.utm_campaign } : {}),
    ...(answers.utm_term ? { utm_term: answers.utm_term } : {}),
    ...(answers.utm_content ? { utm_content: answers.utm_content } : {}),
    ...(answers.gclid ? { gclid: answers.gclid } : {}),
    ...(answers.fbclid ? { fbclid: answers.fbclid } : {}),
  };

  // last_data_at is written in the lead's transaction. A crash cannot commit the lead and leave the hub stale.
  const result = await withSystem(form.projectId, async (tx) => {
    const outcome = await ingestLeadTx(tx, {
      projectId: form.projectId,
      source: 'website',
      formId: form.key,
      externalId: sha256(input.rawBody),
      answers,
      ...detectContact(answers),
      attribution,
      receivedAt: new Date().toISOString(),
    });
    if (outcome.created || outcome.merged) {
      await tx
        .update(integrations)
        .set({ lastDataAt: new Date(), updatedAt: new Date() })
        .where(
          and(eq(integrations.projectId, form.projectId), eq(integrations.platform, 'website')),
        );
    }
    return outcome;
  });
  await result.afterCommit().catch((err: unknown) =>
    reportError({
      source: 'api',
      fingerprint: 'website:notify',
      message: err instanceof Error ? `${err.name}: ${err.message}` : 'notify failed',
      context: { projectId: form.projectId },
    }),
  );
  return quiet;
}
