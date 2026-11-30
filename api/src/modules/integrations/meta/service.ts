import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Choice } from '../../../contracts/functions.ts';
import { can } from '../../../contracts/session.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { ingestLead } from '../../leads/index.ts';
import { leadForms } from '../../leads/schema.ts';
import {
  type CallbackResult,
  type ConnectConfig,
  type ConnectReason,
  callbackFail,
  callbackOk,
  redirectUriOf,
} from '../connect/config.ts';
import { signState, verifyState } from '../connect/state.ts';
import { ensureIntegration, findIntegration, getToken, putToken } from '../connect/store.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import {
  exchangeLoginCode,
  formQuestions,
  type GraphConfig,
  GraphError,
  listLeadForms,
  listPages,
  loginUrl,
  retrieveLead,
  subscribePage,
  tokenExpiry,
} from './graph.ts';

// F5 · Meta Lead Ads: connect (OAuth), Page and form choice, and the leadgen processor. See docs/specs/F5-F6-technical-plan.md.

type Log = { warn(obj: Record<string, unknown>, msg: string): void };
const fail = (reason: ConnectReason): never => {
  throw new AppError(reason === 'form_taken' ? 'CONFLICT' : 'INTEGRATION_ERROR', {
    details: { reason },
  });
};

const gcOf = (cfg: ConnectConfig): GraphConfig => {
  if (!cfg.meta || !cfg.ring) return fail('not_configured');
  return {
    appId: cfg.meta.appId,
    appSecret: cfg.meta.appSecret,
    graphVersion: cfg.meta.graphVersion,
  };
};

/** A Page token sealed together with the Page's name (the name is shown in the hub; only the token is secret). */
const pageSecret = z.object({ t: z.string().min(1), n: z.string() });
const sealPage = (token: string, name: string): string => JSON.stringify({ t: token, n: name });
const openPage = (raw: string): { token: string; name: string } => {
  const p = pageSecret.parse(JSON.parse(raw));
  return { token: p.t, name: p.n };
};

/** Days before expiry at which the connection asks for attention (the PRD asks for at least 5 days of warning). */
export const EXPIRY_WARN_DAYS = 7;

/** Pure: the health a token with this expiry deserves. */
export function healthOfExpiry(
  expiresAt: Date | null,
  now: Date,
): { status: 'connected' | 'needs_attention' | 'broken'; note: string | null } {
  if (!expiresAt) return { status: 'connected', note: null };
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return { status: 'broken', note: 'token_expired' };
  const days = Math.ceil(ms / 86_400_000);
  return days <= EXPIRY_WARN_DAYS
    ? { status: 'needs_attention', note: `expires_in_${days}_days` }
    : { status: 'connected', note: null };
}

// ---- 1. connect -----------------------------------------------------------------------------------------------------

/** Step 1: the Facebook login URL for this client. Writes the (not yet connected) integration row. */
export async function metaStart(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ integrationId: string; oauthUrl: string }> {
  const gc = gcOf(cfg);
  const row = await withSystem(projectId, (tx) =>
    ensureIntegration(tx, projectId, 'meta', 'fixture'),
  );
  const state = signState(cfg.stateSecret, { projectId, userId: session.userId, platform: 'meta' });
  return {
    integrationId: row.id,
    oauthUrl: loginUrl(gc, redirectUriOf(cfg, 'meta'), state, cfg.meta?.leadConfigId),
  };
}

/**
 * Step 2, the OAuth callback (forwarded by the web app, see routes/oauth.ts). Never throws: a failure is a `reason` and
 * nothing stored. The state must name this same signed-in user and a project they may manage. The code, tokens and
 * state never reach a log or an audit row.
 */
export async function metaCallback(
  cfg: ConnectConfig,
  session: ResolvedSession,
  q: { code?: string | undefined; state?: string | undefined; error?: string | undefined },
  log: Log,
): Promise<CallbackResult> {
  const claim = q.state ? verifyState(cfg.stateSecret, q.state, 'meta') : null;
  if (!claim || claim.userId !== session.userId) return callbackFail(null, 'denied');
  const { projectId, userId } = claim;
  if (!can(session, 'integration.manage', projectId)) return callbackFail(null, 'denied');
  if (q.error || !q.code) return callbackFail(projectId, 'denied');
  if (!cfg.meta || !cfg.ring) return callbackFail(projectId, 'not_configured');
  const ring = cfg.ring;
  const gc = gcOf(cfg);

  try {
    const userToken = await exchangeLoginCode(gc, q.code, redirectUriOf(cfg, 'meta'));
    const pages = await listPages(gc, userToken);
    if (pages.length === 0) return callbackFail(projectId, 'no_pages');
    const expiry = await tokenExpiry(gc, userToken);

    const outcome = await withSystem(projectId, async (tx) => {
      const integration = await ensureIntegration(tx, projectId, 'meta', 'fixture');
      // Reconnect = the Page was already chosen. Before that, a second sign-in simply starts over with the new list.
      const reconnect = integration.status !== 'not_connected';
      const have = await tx
        .select({ ref: integrationTokens.accountRef })
        .from(integrationTokens)
        .where(eq(integrationTokens.integrationId, integration.id));
      const known = new Set(have.map((h) => h.ref));
      // Reconnect refreshes only the chosen Page, so the choice and every form mapping survive. If this person can no
      // longer use that Page there is nothing to refresh: the connection must not be reported as healthy.
      if (reconnect && !pages.some((p) => known.has(p.id))) return 'page_missing' as const;
      const keep = reconnect ? pages.filter((p) => known.has(p.id)) : pages;
      for (const p of keep) {
        await putToken(tx, ring, {
          projectId,
          integrationId: integration.id,
          accountRef: p.id,
          value: sealPage(p.accessToken, p.name),
          expiresAt: expiry.expiresAt,
        });
      }
      if (reconnect) {
        await tx
          .update(integrations)
          .set({ status: 'connected', note: null, updatedAt: new Date() })
          .where(eq(integrations.id, integration.id));
      }
      await audit(tx, {
        actor: { kind: 'user', id: userId },
        action: reconnect ? 'integration.reconnected' : 'integration.connected',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform: 'meta', pages: keep.length },
      });
      await emitChange(tx, 'health', projectId, integration.id);
      return 'ok' as const;
    });
    return outcome === 'ok' ? callbackOk(projectId) : callbackFail(projectId, 'page_role_missing');
  } catch (err) {
    const rejected = err instanceof GraphError && err.kind === 'rejected';
    const reason: ConnectReason = rejected ? 'code_expired' : 'graph_unavailable';
    log.warn({ route: 'oauth.meta.callback', reason }, 'meta connect failed');
    return callbackFail(projectId, reason);
  }
}

// ---- 2. choices -----------------------------------------------------------------------------------------------------

/** Pages the person can pick; once a Page is chosen, also its active lead forms. */
export async function metaChoices(
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ choices: Choice[] }> {
  const gc = gcOf(cfg);
  const ring = cfg.ring as NonNullable<ConnectConfig['ring']>;
  return withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'meta');
    if (!integration) return { choices: [] };
    const rows = await tx
      .select({ ref: integrationTokens.accountRef })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, integration.id));
    const choices: Choice[] = [];
    for (const r of rows) {
      const tok = await getToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: r.ref,
      });
      if (!tok) continue;
      const page = openPage(tok.value);
      choices.push({ id: r.ref, label: page.name, kind: 'page' });
      if (integration.status !== 'not_connected') {
        try {
          for (const f of await listLeadForms(gc, page.token, r.ref)) {
            choices.push({ id: f.id, label: f.name, kind: 'form' });
          }
        } catch (err) {
          if (err instanceof GraphError) return fail('graph_unavailable');
          throw err;
        }
      }
    }
    return { choices };
  });
}

const isUniqueViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
};

const defaultTarget = (type: string | null): 'name' | 'email' | 'phone' | 'custom' =>
  type === 'FULL_NAME'
    ? 'name'
    : type === 'EMAIL'
      ? 'email'
      : type === 'PHONE'
        ? 'phone'
        : 'custom';

/**
 * First save: exactly one Page id (subscribes the app to its leads, drops the other Pages' tokens, marks the
 * connection connected). Later saves: lead form ids of that Page (adds `lead_forms` rows with a default mapping).
 */
export async function metaSaveChoices(
  session: ResolvedSession,
  projectId: string,
  ids: string[],
  cfg: ConnectConfig,
): Promise<void> {
  const gc = gcOf(cfg);
  const ring = cfg.ring as NonNullable<ConnectConfig['ring']>;
  const unique = [...new Set(ids)];
  return withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'meta');
    if (!integration) throw new AppError('NOT_FOUND');
    const tokens = await tx
      .select({ ref: integrationTokens.accountRef })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, integration.id));

    if (integration.status === 'not_connected') {
      const pageId = unique[0];
      if (unique.length !== 1 || !pageId || !tokens.some((t) => t.ref === pageId)) {
        throw new AppError('VALIDATION', { details: { reason: 'choose_one_page' } });
      }
      const tok = await getToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: pageId,
      });
      if (!tok) throw new AppError('NOT_FOUND');
      const page = openPage(tok.value);
      let subscribed = false;
      try {
        subscribed = await subscribePage(gc, page.token, pageId);
      } catch (err) {
        if (!(err instanceof GraphError)) throw err;
        if (err.kind === 'rejected' && (err.code === 200 || err.code === 10))
          return fail('page_role_missing');
        return fail('graph_unavailable');
      }
      if (!subscribed) return fail('subscribe_failed');
      await tx
        .delete(integrationTokens)
        .where(
          and(
            eq(integrationTokens.integrationId, integration.id),
            ne(integrationTokens.accountRef, pageId),
          ),
        );
      await tx
        .update(integrations)
        .set({ status: 'connected', accountLabel: page.name, note: null, updatedAt: new Date() })
        .where(eq(integrations.id, integration.id));
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.choices_saved',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform: 'meta', pages: 1, forms: 0 },
      });
      await emitChange(tx, 'health', projectId, integration.id);
      return;
    }

    const pageId = tokens[0]?.ref;
    if (!pageId || tokens.length !== 1) throw new AppError('NOT_FOUND');
    const tok = await getToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: pageId,
    });
    if (!tok) throw new AppError('NOT_FOUND');
    const page = openPage(tok.value);
    let available: { id: string; name: string }[];
    try {
      available = await listLeadForms(gc, page.token, pageId);
    } catch (err) {
      if (err instanceof GraphError) return fail('graph_unavailable');
      throw err;
    }
    const chosen = available.filter((f) => unique.includes(f.id));
    if (chosen.length !== unique.length) {
      throw new AppError('VALIDATION', { details: { reason: 'unknown_form' } });
    }
    // A form that already belongs to another client is invisible here (RLS) but the global unique key still refuses it.
    const taken = await tx
      .select({ id: leadForms.externalFormId, integrationId: leadForms.integrationId })
      .from(leadForms)
      .where(inArray(leadForms.externalFormId, unique));
    if (taken.some((t) => t.integrationId !== integration.id)) return fail('form_taken');
    const have = new Set(taken.map((t) => t.id));
    for (const f of chosen) {
      if (have.has(f.id)) continue;
      let mapping: Record<string, string> = {};
      try {
        const questions = await formQuestions(gc, page.token, f.id);
        mapping = Object.fromEntries(questions.map((q) => [q.key, defaultTarget(q.type)]));
      } catch (err) {
        if (!(err instanceof GraphError)) throw err; // questions are a convenience: the form still connects
      }
      try {
        await tx.transaction(async (sp) => {
          await sp.insert(leadForms).values({
            projectId,
            integrationId: integration.id,
            externalFormId: f.id,
            name: f.name,
            mapping,
          });
        });
      } catch (err) {
        // Another client already holds this form: the global unique key refuses it. Nothing about them is revealed.
        if (isUniqueViolation(err)) return fail('form_taken');
        throw err;
      }
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.choices_saved',
      projectId,
      entity: 'integration',
      entityId: integration.id,
      meta: { platform: 'meta', pages: 0, forms: chosen.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
  });
}

// ---- 3. leadgen processing -------------------------------------------------------------------------------------------

const leadgenEnvelope = z.object({
  object: z.literal('page'),
  entry: z.array(
    z.object({
      changes: z
        .array(
          z.object({
            field: z.string(),
            value: z.object({
              leadgen_id: z.union([z.string(), z.number()]).transform(String),
              page_id: z.union([z.string(), z.number()]).transform(String).optional(),
              form_id: z.union([z.string(), z.number()]).transform(String).optional(),
              ad_id: z.union([z.string(), z.number()]).transform(String).optional(),
              created_time: z.number().optional(),
            }),
          }),
        )
        .default([]),
    }),
  ),
});

/** `object: 'page'` is a Lead Ads delivery (WhatsApp ones say `whatsapp_business_account`, F3b). */
export const isLeadgenPayload = (payload: unknown): boolean =>
  typeof payload === 'object' &&
  payload !== null &&
  (payload as { object?: unknown }).object === 'page';

/** Graph throttling (app, user, page and lead-retrieval limits): worth a retry, never a lost lead. */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

/**
 * A problem with one item that no retry can fix (an unreadable stored token, a lead the ingest refuses). Anything else
 * (database, network, queue) is transient and still throws, so the whole delivery is retried and nothing is lost.
 */
const isPermanent = (err: unknown): boolean =>
  err instanceof z.ZodError ||
  err instanceof SyntaxError ||
  (err instanceof AppError && err.code === 'VALIDATION');

export type LeadgenOutcome = { ingested: number; skipped: Record<string, number> };

const TEST_MARKER = '<test lead: dummy data for';
/** The Lead Ads Testing Tool fills every answer with a marked dummy value (⚑ confirm on the first real test). */
/**
 * Meta writes `created_time` as `2026-11-28T10:00:00+0000` (no colon in the offset), which is not an ISO datetime to
 * Zod. Parsed here and re-written as UTC; an unreadable value falls back to the webhook's own time, then to now.
 */
export function receivedAtOf(graphTime: string | null, webhookSeconds: number | undefined): string {
  for (const candidate of [
    graphTime ? Date.parse(graphTime) : Number.NaN,
    (webhookSeconds ?? Number.NaN) * 1000,
  ]) {
    if (Number.isFinite(candidate)) return new Date(candidate).toISOString();
  }
  return new Date().toISOString();
}

export const isTestLead = (fields: { value: string }[]): boolean =>
  fields.length > 0 && fields.every((f) => f.value.toLowerCase().startsWith(TEST_MARKER));

/**
 * One stored `leadgen` delivery → leads. Transient trouble (Graph timeout/5xx) throws so the queue retries; a lead
 * that is gone, a form nobody connected, or a revoked Page is counted and skipped, never retried forever.
 */
export async function processLeadgen(
  payload: unknown,
  cfg: ConnectConfig,
  log: Log,
): Promise<LeadgenOutcome> {
  const gc = gcOf(cfg);
  const ring = cfg.ring as NonNullable<ConnectConfig['ring']>;
  const env = leadgenEnvelope.parse(payload);
  const out: LeadgenOutcome = { ingested: 0, skipped: {} };
  const skip = (why: string) => {
    out.skipped[why] = (out.skipped[why] ?? 0) + 1;
  };

  for (const entry of env.entry) {
    for (const change of entry.changes) {
      if (change.field !== 'leadgen') continue;
      const v = change.value;
      try {
        if (!v.form_id) {
          skip('no_form');
          continue;
        }
        const found = await withSystem(null, async (tx) => {
          const [row] = await tx
            .select({ projectId: leadForms.projectId, integrationId: leadForms.integrationId })
            .from(leadForms)
            .where(eq(leadForms.externalFormId, v.form_id as string));
          return row;
        });
        // Only a Meta connection can own a Lead Ads form. (Integrations are tenant rows, so this is checked inside the
        // owning project, not in the cross-project lookup above.)
        const route =
          found &&
          (await withSystem(found.projectId, async (tx) => {
            const [i] = await tx
              .select({ platform: integrations.platform })
              .from(integrations)
              .where(eq(integrations.id, found.integrationId));
            return i?.platform === 'meta' ? found : undefined;
          }));
        if (!route) {
          skip('unrouted');
          continue;
        }
        const { projectId, integrationId } = route;
        const page = await withSystem(projectId, async (tx) => {
          const rows = await tx
            .select({ ref: integrationTokens.accountRef })
            .from(integrationTokens)
            .where(eq(integrationTokens.integrationId, integrationId));
          const ref = (v.page_id && rows.find((r) => r.ref === v.page_id)?.ref) ?? rows[0]?.ref;
          if (!ref) return null;
          const tok = await getToken(tx, ring, { projectId, integrationId, accountRef: ref });
          return tok ? openPage(tok.value) : null;
        });
        if (!page) {
          skip('no_token');
          continue;
        }

        let lead: Awaited<ReturnType<typeof retrieveLead>>;
        try {
          lead = await retrieveLead(gc, page.token, v.leadgen_id);
        } catch (err) {
          if (
            !(err instanceof GraphError) ||
            err.kind === 'unavailable' ||
            RATE_LIMIT_CODES.has(err.code ?? 0)
          )
            throw err; // transient: the queue retries (Graph rate limits answer 400 with these codes)
          if (err.code === 190) {
            await markBroken(projectId, integrationId, 'page_access');
            skip('page_access');
          } else {
            log.warn({ route: 'meta.leadgen', code: err.code }, 'meta lead not retrievable');
            skip('lead_gone');
          }
          continue;
        }

        const answers: Record<string, string> = {};
        for (const f of lead.fields) if (f.value.trim() !== '') answers[f.name] = f.value;
        await ingestLead({
          projectId,
          source: 'meta',
          externalId: lead.id,
          formId: v.form_id,
          ...(lead.campaign ? { campaign: lead.campaign } : {}),
          answers,
          attribution: { adId: lead.adId ?? v.ad_id },
          receivedAt: receivedAtOf(lead.createdTime, v.created_time),
          isTest: isTestLead(lead.fields),
        });
        await withSystem(projectId, (tx) =>
          tx
            .update(integrations)
            .set({ lastDataAt: new Date() })
            .where(eq(integrations.id, integrationId)),
        );
        out.ingested += 1;
      } catch (err) {
        // One bad item must not hold back the others in the same delivery (or mark the row failed for good).
        if (!isPermanent(err)) throw err;
        log.warn(
          { route: 'meta.leadgen', errorName: (err as Error).name },
          'meta lead item skipped',
        );
        skip('item_error');
      }
    }
  }
  return out;
}

async function markBroken(projectId: string, integrationId: string, note: string): Promise<void> {
  await withSystem(projectId, async (tx) => {
    await tx
      .update(integrations)
      .set({ status: 'broken', note, updatedAt: new Date() })
      .where(eq(integrations.id, integrationId));
    await emitChange(tx, 'health', projectId, integrationId);
  });
}

// ---- 4. health --------------------------------------------------------------------------------------------------------

/** The health F14a's job writes for this connection (it owns the schedule and the alerts). */
export async function metaHealth(
  projectId: string,
  integrationId: string,
  now = new Date(),
): Promise<{
  status: 'not_connected' | 'connected' | 'needs_attention' | 'broken';
  note: string | null;
}> {
  return withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (!integration || integration.status === 'not_connected')
      return { status: 'not_connected', note: null };
    if (integration.status === 'broken' && integration.note === 'page_access') {
      return { status: 'broken', note: 'page_access' };
    }
    const [tok] = await tx
      .select({ expiresAt: integrationTokens.expiresAt })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, integrationId));
    if (!tok) return { status: 'not_connected', note: null };
    return healthOfExpiry(tok.expiresAt, now);
  });
}
