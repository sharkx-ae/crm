import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Choice } from '../../../contracts/functions.ts';
import { can } from '../../../contracts/session.ts';
import type { TiktokEnv } from '../../../lib/env.ts';
import { AppError } from '../../../lib/errors/index.ts';
import type { ResolvedSession } from '../../../lib/http/route.ts';
import { emitChange, withSystem } from '../../../lib/tenant/index.ts';
import { audit } from '../../audit/index.ts';
import { actorOf } from '../../auth/actor.ts';
import { leadForms } from '../../leads/schema.ts';
import type { AdapterLog, OauthQuery } from '../_shared/adapter.ts';
import { addLeadForms } from '../_shared/leads.ts';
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
import { integrations } from '../hub/schema.ts';
import {
  authUrl,
  exchangeAuthCode,
  formFields,
  listAdvertisers,
  listForms,
  subscribeLeads,
  TiktokError,
} from './api.ts';

// F9a · TikTok lead forms: connect (OAuth), advertiser and form choice. See docs/specs/F9a-technical-plan.md §3 and §4.2.
// The token, the chosen advertiser and the list TikTok shared live in ONE sealed value (`account_ref = 'oauth'`); only the
// access token in it is secret. No token, auth code or state ever reaches a log or an audit row.

type Log = AdapterLog;

const fail = (reason: ConnectReason): never => {
  throw new AppError(reason === 'form_taken' ? 'CONFLICT' : 'INTEGRATION_ERROR', {
    details: { reason },
  });
};

/**
 * `lead_forms.external_form_id` is unique across clients and platforms. Meta and TikTok form ids are both numeric
 * strings and could collide, so TikTok ones are stored as `tiktok:<id>` (Google does the same with `google:`).
 */
export const TIKTOK_FORM_PREFIX = 'tiktok:';
export const tiktokFormId = (id: string): string => `${TIKTOK_FORM_PREFIX}${id}`;

export const OAUTH_REF = 'oauth';
/** `integrations.note` when TikTok refused our webhook subscription: leads still arrive by polling. */
export const NOTE_WEBHOOK_OFF = 'webhook_off';

const appOf = (
  cfg: ConnectConfig,
): { app: TiktokEnv; ring: NonNullable<ConnectConfig['ring']> } => {
  if (!cfg.tiktok || !cfg.ring) return fail('not_configured');
  return { app: cfg.tiktok, ring: cfg.ring };
};

const secret = z.object({
  t: z.string().min(1),
  a: z.string().nullable(),
  n: z.string().nullable(),
  ids: z.array(z.string()),
});
export type TiktokSecret = {
  token: string;
  advertiserId: string | null;
  name: string | null;
  ids: string[];
};
export const sealSecret = (s: TiktokSecret): string =>
  JSON.stringify({ t: s.token, a: s.advertiserId, n: s.name, ids: s.ids });
export const openSecret = (raw: string): TiktokSecret => {
  const p = secret.parse(JSON.parse(raw));
  return { token: p.t, advertiserId: p.a, name: p.n, ids: p.ids };
};

/** What a failed TikTok call means for the person, in the same reason words as the other platforms. */
function reasonOf(err: unknown): ConnectReason {
  if (!(err instanceof TiktokError)) throw err;
  if (err.kind === 'permission') return 'leads_permission_missing';
  if (err.kind === 'auth') return 'code_expired'; // the token is refused: sign in again
  return 'tiktok_unavailable';
}

// ---- 1. connect -----------------------------------------------------------------------------------------------------

/** Step 1: the TikTok sign-in URL for this client. Writes the (not yet connected) integration row. */
export async function tiktokStart(
  session: ResolvedSession,
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ integrationId: string; oauthUrl: string }> {
  const { app } = appOf(cfg);
  const row = await withSystem(projectId, (tx) =>
    ensureIntegration(tx, projectId, 'tiktok', 'fixture'),
  );
  const state = signState(
    cfg.stateSecret,
    { projectId, userId: session.userId, platform: 'tiktok' },
    Date.now(),
    cfg.stateChannel,
  );
  return {
    integrationId: row.id,
    oauthUrl: authUrl(app, redirectUriOf(cfg, 'tiktok'), state),
  };
}

/**
 * Step 2, the OAuth callback (the web app forwards TikTok's `auth_code` as `code`). Never throws: a failure is a `reason`
 * and nothing stored. The state must name this same signed-in user and a project they may manage.
 */
export async function tiktokCallback(
  cfg: ConnectConfig,
  session: ResolvedSession,
  q: OauthQuery,
  log: Log,
): Promise<CallbackResult> {
  const claim = q.state
    ? verifyState(cfg.stateSecret, q.state, 'tiktok', Date.now(), cfg.stateChannel)
    : null;
  if (!claim || claim.userId !== session.userId) return callbackFail(null, 'denied');
  const { projectId, userId } = claim;
  if (!can(session, 'integration.manage', projectId)) return callbackFail(null, 'denied');
  if (q.error || !q.code) return callbackFail(projectId, 'denied');
  if (!cfg.tiktok || !cfg.ring) return callbackFail(projectId, 'not_configured');
  const { app, ring } = appOf(cfg);

  try {
    const grant = await exchangeAuthCode(app, q.code);
    if (grant.advertiserIds.length === 0) return callbackFail(projectId, 'advertiser_missing');

    const outcome = await withSystem(projectId, async (tx) => {
      const integration = await ensureIntegration(tx, projectId, 'tiktok', 'fixture');
      // Reconnect = the advertiser was already chosen. Before that, a second sign-in simply starts over.
      const reconnect = integration.status !== 'not_connected';
      const had = await getToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: OAUTH_REF,
      });
      const before = had ? openSecret(had.value) : null;
      // Reconnect refreshes the token only: the chosen advertiser and every form mapping survive. If this person can no
      // longer use that advertiser there is nothing to refresh: the connection must not be reported as healthy.
      if (reconnect && before?.advertiserId && !grant.advertiserIds.includes(before.advertiserId)) {
        return 'advertiser_missing' as const;
      }
      const keep =
        reconnect && before ? { a: before.advertiserId, n: before.name } : { a: null, n: null };
      await putToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: OAUTH_REF,
        value: sealSecret({
          token: grant.accessToken,
          advertiserId: keep.a,
          name: keep.n,
          ids: grant.advertiserIds,
        }),
        expiresAt: grant.expiresAt,
      });
      if (reconnect) {
        await tx
          .update(integrations)
          .set({
            status: 'connected',
            // A refused webhook subscription is not fixed by signing in again: keep saying so.
            note: integration.note === NOTE_WEBHOOK_OFF ? NOTE_WEBHOOK_OFF : null,
            updatedAt: new Date(),
          })
          .where(eq(integrations.id, integration.id));
      }
      await audit(tx, {
        actor: { kind: 'user', id: userId },
        action: reconnect ? 'integration.reconnected' : 'integration.connected',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform: 'tiktok', advertisers: grant.advertiserIds.length },
      });
      await emitChange(tx, 'health', projectId, integration.id);
      return 'ok' as const;
    });
    return outcome === 'ok' ? callbackOk(projectId) : callbackFail(projectId, 'advertiser_missing');
  } catch (err) {
    if (!(err instanceof TiktokError)) throw err;
    const reason: ConnectReason =
      err.kind === 'unavailable' || err.kind === 'rate_limit'
        ? 'tiktok_unavailable'
        : 'code_expired';
    log.warn({ route: 'oauth.tiktok.callback', reason, code: err.code }, 'tiktok connect failed');
    return callbackFail(projectId, reason);
  }
}

// ---- 2. choices -----------------------------------------------------------------------------------------------------

/** Before an advertiser is chosen: the ad accounts the person shared. After: that advertiser's instant forms. */
export async function tiktokChoices(
  projectId: string,
  cfg: ConnectConfig,
): Promise<{ choices: Choice[] }> {
  const { app, ring } = appOf(cfg);
  const state = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'tiktok');
    if (!integration) return null;
    const tok = await getToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: OAUTH_REF,
    });
    return tok ? { integration, secret: openSecret(tok.value) } : null;
  });
  if (!state) return { choices: [] };
  const { integration, secret: s } = state;
  try {
    if (integration.status === 'not_connected' || !s.advertiserId) {
      const named = await listAdvertisers(app, s.token);
      return {
        choices: named
          .filter((a) => s.ids.includes(a.id))
          .map((a) => ({ id: a.id, label: a.name || a.id, kind: 'account' as const })),
      };
    }
    const forms = await listForms(s.token, s.advertiserId);
    return {
      choices: forms.map((f) => ({ id: f.id, label: f.name || f.id, kind: 'form' as const })),
    };
  } catch (err) {
    return fail(reasonOf(err));
  }
}

const defaultTarget = (type: string | null): 'name' | 'email' | 'phone' | 'custom' =>
  type === 'name'
    ? 'name'
    : type === 'email'
      ? 'email'
      : type === 'phone_number'
        ? 'phone'
        : 'custom';

/**
 * First save: exactly one advertiser id (one of those TikTok shared): marks the connection connected and asks TikTok to
 * push leads to our webhook. Later saves: form ids of that advertiser (adds `lead_forms` rows with a default mapping).
 * TikTok is asked FIRST, outside any transaction (each call may wait up to its timeout, and a transaction holds a pooled
 * connection with the client's tenant context); the database is written afterwards, in one short transaction.
 */
export async function tiktokSaveChoices(
  session: ResolvedSession,
  projectId: string,
  ids: string[],
  cfg: ConnectConfig,
): Promise<void> {
  const { app, ring } = appOf(cfg);
  const unique = [...new Set(ids)];
  const state = await withSystem(projectId, async (tx) => {
    const integration = await findIntegration(tx, projectId, 'tiktok');
    if (!integration) throw new AppError('NOT_FOUND');
    const tok = await getToken(tx, ring, {
      projectId,
      integrationId: integration.id,
      accountRef: OAUTH_REF,
    });
    if (!tok) throw new AppError('NOT_FOUND');
    return { integration, expiresAt: tok.expiresAt, s: openSecret(tok.value) };
  });
  const { integration, expiresAt, s } = state;

  if (integration.status === 'not_connected' || !s.advertiserId) {
    const advertiserId = unique[0];
    if (unique.length !== 1 || !advertiserId || !s.ids.includes(advertiserId)) {
      throw new AppError('VALIDATION', { details: { reason: 'choose_one_advertiser' } });
    }
    // The name is shown in the hub; if TikTok cannot give it now, the id stands in and the connect still works.
    let name = advertiserId;
    try {
      const found = (await listAdvertisers(app, s.token)).find((a) => a.id === advertiserId);
      if (found?.name) name = found.name;
    } catch (err) {
      if (!(err instanceof TiktokError)) throw err;
    }
    // A refused subscription does not fail the connect: polling still brings the leads (plan §4.2).
    let note: string | null = null;
    try {
      await subscribeLeads(app, s.token, advertiserId, `${cfg.apiUrl}/webhooks/tiktok`);
    } catch (err) {
      if (!(err instanceof TiktokError)) throw err;
      note = NOTE_WEBHOOK_OFF;
    }
    await withSystem(projectId, async (tx) => {
      await putToken(tx, ring, {
        projectId,
        integrationId: integration.id,
        accountRef: OAUTH_REF,
        value: sealSecret({ ...s, advertiserId, name }),
        expiresAt,
      });
      await tx
        .update(integrations)
        .set({ status: 'connected', accountLabel: name, note, updatedAt: new Date() })
        .where(eq(integrations.id, integration.id));
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.choices_saved',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform: 'tiktok', advertisers: 1, forms: 0 },
      });
      await emitChange(tx, 'health', projectId, integration.id);
    });
    return;
  }

  const advertiserId = s.advertiserId;
  let available: { id: string; name: string }[];
  try {
    available = await listForms(s.token, advertiserId);
  } catch (err) {
    return fail(reasonOf(err));
  }
  const chosen = available.filter((f) => unique.includes(f.id));
  if (chosen.length !== unique.length) {
    throw new AppError('VALIDATION', { details: { reason: 'unknown_form' } });
  }
  // A form that already belongs to another client is invisible here (RLS) but the global unique key still refuses it.
  const taken = await withSystem(projectId, (tx) =>
    tx
      .select({ id: leadForms.externalFormId, integrationId: leadForms.integrationId })
      .from(leadForms)
      .where(inArray(leadForms.externalFormId, unique.map(tiktokFormId))),
  );
  if (taken.some((t) => t.integrationId !== integration.id)) return fail('form_taken');
  const have = new Set(taken.map((t) => t.id));
  const forms: { externalFormId: string; name: string; mapping: Record<string, string> }[] = [];
  for (const f of chosen) {
    if (have.has(tiktokFormId(f.id))) continue;
    let mapping: Record<string, string> = {};
    try {
      const fields = await formFields(s.token, advertiserId, f.id);
      mapping = Object.fromEntries(fields.map((q) => [q.key, defaultTarget(q.type)]));
    } catch (err) {
      if (!(err instanceof TiktokError)) throw err; // questions are a convenience: the form still connects
    }
    forms.push({ externalFormId: tiktokFormId(f.id), name: f.name || f.id, mapping });
  }
  await withSystem(projectId, async (tx) => {
    if (
      (await addLeadForms(tx, { projectId, integrationId: integration.id, forms })) === 'form_taken'
    ) {
      return fail('form_taken');
    }
    await audit(tx, {
      actor: actorOf(session),
      action: 'integration.choices_saved',
      projectId,
      entity: 'integration',
      entityId: integration.id,
      meta: { platform: 'tiktok', advertisers: 0, forms: chosen.length },
    });
    await emitChange(tx, 'health', projectId, integration.id);
  });
}
