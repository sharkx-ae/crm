import { and, eq, inArray, like } from 'drizzle-orm';
import { z } from 'zod';
import type { HealthState } from '../../../contracts/common.ts';
import type { Choice } from '../../../contracts/functions.ts';
import { can } from '../../../contracts/session.ts';
import { AppError } from '../../../lib/errors/index.ts';
import { emitChange, type Tx, withSystem } from '../../../lib/tenant/index.ts';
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
import {
  ensureIntegration,
  findIntegration,
  getToken,
  type IntegrationRow,
  putToken,
} from '../connect/store.ts';
import { integrations } from '../hub/schema.ts';
import type { AdapterHealth, LeadAdapter, OauthPlatform } from './adapter.ts';
import { isTransient, LeadApiError } from './api-error.ts';
import { healthOfExpiry, quietHealth, worstOf } from './health.ts';
import { addLeadForms, markBroken, touchLastData } from './leads.ts';
import { collapseFieldKeys, collapseName, defaultTarget } from './names.ts';
import {
  noteOf,
  pollForms,
  pollWindow,
  readCursor,
  type Skips,
  sliceWindow,
  writeCursor,
} from './poll.ts';

// F9b · the connect, choose, poll and health flow of a platform that works like TikTok's after F9a: sign in, share ad
// accounts, pick one, pick its lead forms, then poll (plan §2). LinkedIn and Snapchat each give a small `driver` (their HTTP
// calls and the words of their failures) and get a LeadAdapter's oauth / choices / saveChoices / poll / health / refresh.
// Rules kept: no token, code, state, lead answer or PII in a log, an audit row or an error; tenant rows only through
// `withSystem(projectId)`; the route has already checked `integration.manage` for the project.

export const OAUTH_REF = 'oauth';

/** What one connection keeps sealed in `account_ref = 'oauth'`. Only the tokens in it are secret. */
export type Secret = {
  token: string;
  refresh: string | null;
  /** When the access token ends, ms since epoch, for platforms that renew it in the background (Snapchat). */
  accessExpiresAt: number | null;
  accountId: string | null;
  name: string | null;
  /** The ad account ids the person shared at sign-in. */
  ids: string[];
};
const secretSchema = z.object({
  t: z.string().min(1),
  r: z.string().nullable(),
  x: z.number().nullable(),
  a: z.string().nullable(),
  n: z.string().nullable(),
  ids: z.array(z.string()),
});
export const sealSecret = (s: Secret): string =>
  JSON.stringify({
    t: s.token,
    r: s.refresh,
    x: s.accessExpiresAt,
    a: s.accountId,
    n: s.name,
    ids: s.ids,
  });
export const openSecret = (raw: string): Secret => {
  const p = secretSchema.parse(JSON.parse(raw));
  return {
    token: p.t,
    refresh: p.r,
    accessExpiresAt: p.x,
    accountId: p.a,
    name: p.n,
    ids: p.ids,
  };
};

/** One lead, as every driver normalises it. The shared code never sees a platform's own shape. */
export type PlatformLead = {
  id: string;
  /** The platform's form id, without our prefix. */
  formId: string;
  /** ISO time the lead was submitted, or null when the platform did not say. */
  createdAt: string | null;
  campaign: string | null;
  adId: string | null;
  isTest: boolean;
  fields: { name: string; value: string }[];
};

type App = { clientId: string; clientSecret: string };

export type AccountFormsDriver = {
  platform: Extract<OauthPlatform, 'linkedin' | 'snapchat'>;
  /** `lead_forms.external_form_id` prefix, with the colon. */
  formPrefix: string;
  /** `integrations.note` while the platform refuses our token: the card says Reconnect. */
  noteAccess: string;
  /**
   * Other broken notes the 5-minute health read must keep. A successful live probe still clears them, because that
   * read passes sticky false. LinkedIn uses this for a retired API version.
   */
  heldNotes?: readonly string[];
  /**
   * A refusal the card must show, after which the poll stops. Return the note code, or null to count it and leave
   * the card. LinkedIn: HTTP 426, the API version is gone.
   */
  stopNote?(err: LeadApiError): string | null;
  /** LinkedIn lists an account's leads in one call; Snapchat lists a form's leads. */
  leadsBy: 'account' | 'form';
  /** The words of a failure at connect (`integrations.reason.<reason>`). */
  reasons: { noAccount: ConnectReason; permission: ConnectReason; unavailable: ConnectReason };
  enabled(cfg: ConnectConfig): App | null;
  authUrl(app: App, redirectUri: string, state: string): string;
  /** The code → a secret that already lists the ad accounts shared (`ids`) and when the token ends. */
  exchange(
    app: App,
    redirectUri: string,
    code: string,
    now: Date,
  ): Promise<{ secret: Secret; expiresAt: Date | null }>;
  /** A renewed secret when the access token is (nearly) over, else null. Absent: the token is never renewed here. */
  fresh?(app: App, secret: Secret, now: Date): Promise<Secret | null>;
  accounts(app: App, secret: Secret): Promise<{ id: string; name: string }[]>;
  forms(secret: Secret, accountId: string): Promise<{ id: string; name: string }[]>;
  fields(
    secret: Secret,
    accountId: string,
    formId: string,
  ): Promise<{ key: string; type: string | null }[]>;
  leads(
    secret: Secret,
    o: { accountId: string; formId: string | null; window: { from: Date; to: Date } },
  ): Promise<{ leads: PlatformLead[]; truncated: boolean }>;
  /**
   * Snapchat: the sealed-row key for this form's webhook signing secret. Absent on a platform that does not
   * subscribe a webhook when forms are saved.
   */
  webhookAccountRef?(formId: string): string;
  /**
   * Create or confirm the form's webhook. Returns a new signing secret to seal, or null when the one already
   * sealed is still the one Snap is using. Runs before the database write, under the same `integration.manage`
   * check and audit row as saving the forms.
   */
  subscribe?(
    secret: Secret,
    formId: string,
    webhookUrl: string,
    o: { haveSecret: boolean },
  ): Promise<string | null>;
};

/** The adapter slots this flow fills; each platform's `index.ts` adds its own `platform`, `steps` and the rest. */
export type AccountFormsSlots = Pick<
  LeadAdapter,
  'oauth' | 'choices' | 'saveChoices' | 'poll' | 'health' | 'refresh'
> & {
  oauth: NonNullable<LeadAdapter['oauth']>;
  choices: NonNullable<LeadAdapter['choices']>;
  saveChoices: NonNullable<LeadAdapter['saveChoices']>;
  poll: NonNullable<LeadAdapter['poll']>;
  health: NonNullable<LeadAdapter['health']>;
  refresh: NonNullable<LeadAdapter['refresh']>;
};

/**
 * The connect row: created when missing, and `awaiting` becomes `fixture`. A demo or staging project is seeded with an
 * `awaiting` row; without this its mode would stay `awaiting` after a connect and the poll would skip it for good.
 */
export async function ensureConnectRow(
  tx: Tx,
  projectId: string,
  platform: OauthPlatform,
): Promise<IntegrationRow> {
  const row = await ensureIntegration(tx, projectId, platform, 'fixture');
  if (row.mode !== 'awaiting') return row;
  const [updated] = await tx
    .update(integrations)
    .set({ mode: 'fixture', updatedAt: new Date() })
    .where(eq(integrations.id, row.id))
    .returning();
  return updated ?? row;
}

export function makeAccountFormsSlots(driver: AccountFormsDriver): AccountFormsSlots {
  const { platform } = driver;

  const fail = (reason: ConnectReason): never => {
    throw new AppError(reason === 'form_taken' ? 'CONFLICT' : 'INTEGRATION_ERROR', {
      details: { reason },
    });
  };
  const appOf = (cfg: ConnectConfig) => {
    const app = driver.enabled(cfg);
    if (!app || !cfg.ring) return fail('not_configured');
    return { app, ring: cfg.ring };
  };
  /** What a failed platform call means for the person, in this platform's words. */
  const reasonOf = (err: unknown): ConnectReason => {
    if (!(err instanceof LeadApiError)) throw err;
    if (err.kind === 'permission') return driver.reasons.permission;
    if (err.kind === 'auth') return 'code_expired';
    return driver.reasons.unavailable;
  };
  const ref = (projectId: string, integrationId: string) => ({ projectId, integrationId });

  /** The stored secret, renewed (and re-sealed) first when the platform's access token is over. Network outside any transaction. */
  async function loadSecret(
    projectId: string,
    integrationId: string,
    cfg: ConnectConfig,
    now: Date,
  ): Promise<{ secret: Secret; expiresAt: Date | null } | null> {
    const ring = cfg.ring;
    if (!ring) return null;
    const read = () =>
      withSystem(projectId, (tx) =>
        getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF }),
      );
    let tok = await read();
    if (!tok) return null;
    let secret = openSecret(tok.value);
    const app = driver.enabled(cfg);
    if (!app || !driver.fresh) return { secret, expiresAt: tok.expiresAt };
    let renewed: Secret | null;
    try {
      renewed = await driver.fresh(app, secret, now);
    } catch (err) {
      if (!(err instanceof LeadApiError) || isTransient(err)) throw err;
      // The poll, a hub refresh and a wizard step can all find the access token over at once. If the platform rotates refresh
      // tokens, the first renewal spends the one the others hold, and theirs is refused though nothing is wrong. Look again:
      // when another run has stored a new secret, use it (renewing once more only if even that is over).
      const again = await read();
      const other = again ? openSecret(again.value) : null;
      if (!again || !other || sealSecret(other) === sealSecret(secret)) throw err;
      tok = again;
      secret = other;
      renewed = await driver.fresh(app, secret, now);
    }
    if (renewed) {
      secret = renewed;
      const stored = renewed;
      const expiresAt = tok.expiresAt;
      await withSystem(projectId, (tx) =>
        putToken(tx, ring, {
          projectId,
          integrationId,
          accountRef: OAUTH_REF,
          value: sealSecret(stored),
          expiresAt,
        }),
      );
    }
    return { secret, expiresAt: tok.expiresAt };
  }

  // ---- 1. connect ----------------------------------------------------------------------------------------------------

  const oauth: AccountFormsSlots['oauth'] = {
    async start(session, projectId, cfg) {
      const { app } = appOf(cfg);
      const row = await withSystem(projectId, (tx) => ensureConnectRow(tx, projectId, platform));
      const state = signState(
        cfg.stateSecret,
        { projectId, userId: session.userId, platform },
        Date.now(),
        cfg.stateChannel,
      );
      return {
        integrationId: row.id,
        oauthUrl: driver.authUrl(app, redirectUriOf(cfg, platform), state),
      };
    },

    /** Never throws for a platform failure: a `reason` and nothing stored. The state must name this user and a project they manage. */
    async callback(cfg, session, q, log): Promise<CallbackResult> {
      const claim = q.state
        ? verifyState(cfg.stateSecret, q.state, platform, Date.now(), cfg.stateChannel)
        : null;
      if (!claim || claim.userId !== session.userId) return callbackFail(null, 'denied');
      const { projectId, userId } = claim;
      if (!can(session, 'integration.manage', projectId)) return callbackFail(null, 'denied');
      if (q.error || !q.code) return callbackFail(projectId, 'denied');
      const app = driver.enabled(cfg);
      if (!app || !cfg.ring) return callbackFail(projectId, 'not_configured');
      const ring = cfg.ring;

      try {
        const grant = await driver.exchange(app, redirectUriOf(cfg, platform), q.code, new Date());
        if (grant.secret.ids.length === 0) return callbackFail(projectId, driver.reasons.noAccount);

        const outcome = await withSystem(projectId, async (tx) => {
          const integration = await ensureConnectRow(tx, projectId, platform);
          // Reconnect = an ad account was already chosen. Before that, a second sign-in simply starts over.
          const reconnect = integration.status !== 'not_connected';
          const had = await getToken(tx, ring, {
            projectId,
            integrationId: integration.id,
            accountRef: OAUTH_REF,
          });
          const before = had ? openSecret(had.value) : null;
          // Reconnect refreshes the token only: the chosen account, every form mapping and the poll cursor survive. If this
          // person can no longer use that account there is nothing to refresh, and the card must not say healthy.
          if (reconnect && before?.accountId && !grant.secret.ids.includes(before.accountId)) {
            return 'account_missing' as const;
          }
          const keep =
            reconnect && before ? { a: before.accountId, n: before.name } : { a: null, n: null };
          await putToken(tx, ring, {
            projectId,
            integrationId: integration.id,
            accountRef: OAUTH_REF,
            value: sealSecret({ ...grant.secret, accountId: keep.a, name: keep.n }),
            expiresAt: grant.expiresAt,
          });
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
            meta: { platform, accounts: grant.secret.ids.length },
          });
          await emitChange(tx, 'health', projectId, integration.id);
          return 'ok' as const;
        });
        return outcome === 'ok'
          ? callbackOk(projectId)
          : callbackFail(projectId, driver.reasons.noAccount);
      } catch (err) {
        if (!(err instanceof LeadApiError)) throw err;
        const reason = reasonOf(err);
        log.warn(
          { route: `oauth.${platform}.callback`, reason, status: err.status },
          'connect failed',
        );
        return callbackFail(projectId, reason);
      }
    },
  };

  // ---- 2. choices ----------------------------------------------------------------------------------------------------

  /** The integration and its secret, read in one short transaction (null when there is no sign-in yet). */
  async function stateOf(projectId: string, cfg: ConnectConfig) {
    const { ring } = appOf(cfg);
    const found = await withSystem(projectId, async (tx) => {
      const integration = await findIntegration(tx, projectId, platform);
      if (!integration) return null;
      return { integration };
    });
    if (!found) return null;
    const loaded = await loadSecret(projectId, found.integration.id, { ...cfg, ring }, new Date());
    return loaded
      ? { integration: found.integration, secret: loaded.secret, expiresAt: loaded.expiresAt }
      : null;
  }

  const choices: AccountFormsSlots['choices'] = async (projectId, cfg) => {
    const { app } = appOf(cfg);
    let state: Awaited<ReturnType<typeof stateOf>>;
    try {
      state = await stateOf(projectId, cfg);
    } catch (err) {
      return fail(reasonOf(err));
    }
    if (!state) return { choices: [] };
    const { integration, secret } = state;
    try {
      if (integration.status === 'not_connected' || !secret.accountId) {
        const named = await driver.accounts(app, secret);
        return {
          choices: named
            .filter((a) => secret.ids.includes(a.id))
            .map((a): Choice => ({ id: a.id, label: a.name || a.id, kind: 'account' })),
        };
      }
      const forms = await driver.forms(secret, secret.accountId);
      return {
        choices: forms.map((f): Choice => ({ id: f.id, label: f.name || f.id, kind: 'form' })),
      };
    } catch (err) {
      return fail(reasonOf(err));
    }
  };

  /**
   * First save: exactly one ad account (one the person shared): the connection becomes connected. Later saves: form ids of
   * that account (adds `lead_forms` rows with a default mapping). The platform is asked first; the database written after.
   */
  const saveChoices: AccountFormsSlots['saveChoices'] = async (session, projectId, ids, cfg) => {
    const { app, ring } = appOf(cfg);
    const unique = [...new Set(ids)];
    let state: Awaited<ReturnType<typeof stateOf>>;
    try {
      state = await stateOf(projectId, cfg);
    } catch (err) {
      return fail(reasonOf(err));
    }
    if (!state) throw new AppError('NOT_FOUND');
    const { integration, secret, expiresAt } = state;
    const base = { projectId, integrationId: integration.id };

    if (integration.status === 'not_connected' || !secret.accountId) {
      const accountId = unique[0];
      if (unique.length !== 1 || !accountId || !secret.ids.includes(accountId)) {
        throw new AppError('VALIDATION', { details: { reason: 'choose_one_account' } });
      }
      // The name is shown in the hub; if the platform cannot give it now, the id stands in and the connect still works.
      let name = accountId;
      try {
        const found = (await driver.accounts(app, secret)).find((a) => a.id === accountId);
        if (found?.name) name = found.name;
      } catch (err) {
        if (!(err instanceof LeadApiError)) throw err;
      }
      await withSystem(projectId, async (tx) => {
        await putToken(tx, ring, {
          ...base,
          accountRef: OAUTH_REF,
          value: sealSecret({ ...secret, accountId, name }),
          expiresAt,
        });
        await tx
          .update(integrations)
          .set({ status: 'connected', accountLabel: name, note: null, updatedAt: new Date() })
          .where(eq(integrations.id, integration.id));
        await audit(tx, {
          actor: actorOf(session),
          action: 'integration.choices_saved',
          projectId,
          entity: 'integration',
          entityId: integration.id,
          meta: { platform, accounts: 1, forms: 0 },
        });
        await emitChange(tx, 'health', projectId, integration.id);
      });
      return;
    }

    const accountId = secret.accountId;
    let available: { id: string; name: string }[];
    try {
      available = await driver.forms(secret, accountId);
    } catch (err) {
      return fail(reasonOf(err));
    }
    const chosen = available.filter((f) => unique.includes(f.id));
    if (chosen.length !== unique.length) {
      throw new AppError('VALIDATION', { details: { reason: 'unknown_form' } });
    }
    const have = await withSystem(projectId, async (tx) => {
      const rows = await tx
        .select({ id: leadForms.externalFormId, integrationId: leadForms.integrationId })
        .from(leadForms)
        .where(
          inArray(
            leadForms.externalFormId,
            unique.map((id) => driver.formPrefix + id),
          ),
        );
      return rows;
    });
    if (have.some((t) => t.integrationId !== integration.id)) return fail('form_taken');
    const mine = new Set(have.map((t) => t.id));
    const forms: { externalFormId: string; name: string; mapping: Record<string, string> }[] = [];
    for (const f of chosen) {
      if (mine.has(driver.formPrefix + f.id)) continue;
      let mapping: Record<string, string> = {};
      try {
        const fields = collapseFieldKeys(await driver.fields(secret, accountId, f.id));
        mapping = Object.fromEntries(fields.map((q) => [q.key, defaultTarget(q.type)]));
      } catch (err) {
        if (!(err instanceof LeadApiError)) throw err; // questions are a convenience: the form still connects
      }
      forms.push({ externalFormId: driver.formPrefix + f.id, name: f.name || f.id, mapping });
    }
    // Snapchat: one webhook per chosen form, created before anything is written. The signing secret is sealed in the
    // same transaction as the forms and the one audit row. A failure here writes nothing.
    const toSeal: { accountRef: string; value: string }[] = [];
    if (driver.subscribe && driver.webhookAccountRef) {
      const webhookUrl = `${cfg.apiUrl}/webhooks/${platform}`;
      for (const f of chosen) {
        const accountRef = driver.webhookAccountRef(f.id);
        const have = await withSystem(projectId, (tx) =>
          getToken(tx, ring, { projectId, integrationId: integration.id, accountRef }),
        );
        let next: string | null;
        try {
          next = await driver.subscribe(secret, f.id, webhookUrl, { haveSecret: have !== null });
        } catch (err) {
          if (err instanceof AppError) throw err;
          return fail(reasonOf(err));
        }
        if (next) toSeal.push({ accountRef, value: next });
      }
    }
    await withSystem(projectId, async (tx) => {
      // A form that belongs to another client is hidden here by RLS, but the global unique key still refuses it.
      if (
        (await addLeadForms(tx, { projectId, integrationId: integration.id, forms })) ===
        'form_taken'
      ) {
        return fail('form_taken');
      }
      for (const row of toSeal) {
        await putToken(tx, ring, {
          ...base,
          accountRef: row.accountRef,
          value: row.value,
          expiresAt: null,
        });
      }
      await audit(tx, {
        actor: actorOf(session),
        action: 'integration.choices_saved',
        projectId,
        entity: 'integration',
        entityId: integration.id,
        meta: { platform, accounts: 0, forms: chosen.length, webhooks: toSeal.length },
      });
      await emitChange(tx, 'health', projectId, integration.id);
    });
  };

  // ---- 3. poll -------------------------------------------------------------------------------------------------------

  /** One lead → `ingestLead`; the hub's "last lead" time moves only when the lead is new. */
  async function ingestOne(projectId: string, integrationId: string, lead: PlatformLead) {
    const answers: Record<string, string> = {};
    for (const f of collapseName(lead.fields)) if (f.value.trim() !== '') answers[f.name] = f.value;
    const out = await ingestLead({
      projectId,
      source: platform,
      externalId: lead.id,
      formId: driver.formPrefix + lead.formId,
      ...(lead.campaign ? { campaign: lead.campaign } : {}),
      answers,
      ...(lead.adId ? { attribution: { adId: lead.adId } } : {}),
      receivedAt: lead.createdAt ?? new Date().toISOString(),
      isTest: lead.isTest,
    });
    if (out.created) await touchLastData(projectId, integrationId);
    return { created: out.created };
  }

  /** A problem with one lead that no retry can fix (the ingest refuses it). Anything else (database, queue) is transient. */
  const isPermanent = (err: unknown): boolean =>
    err instanceof z.ZodError ||
    err instanceof SyntaxError ||
    (err instanceof AppError && err.code === 'VALIDATION');

  const poll: AccountFormsSlots['poll'] = async (
    projectId,
    integrationId,
    cfg,
    log,
    now = new Date(),
  ) => {
    const ring = cfg.ring;
    if (!ring) return { ingested: 0, note: 'not_configured' };
    const state = await withSystem(projectId, async (tx) => {
      const [integration] = await tx
        .select()
        .from(integrations)
        .where(eq(integrations.id, integrationId));
      if (
        !integration ||
        integration.platform !== platform ||
        integration.mode === 'awaiting' ||
        (integration.status !== 'connected' && integration.status !== 'needs_attention')
      ) {
        return null;
      }
      const forms = await tx
        .select({ externalFormId: leadForms.externalFormId })
        .from(leadForms)
        .where(
          and(
            eq(leadForms.integrationId, integrationId),
            like(leadForms.externalFormId, `${driver.formPrefix}%`),
          ),
        );
      return {
        integration,
        forms,
        cursor: await readCursor(tx, ring, ref(projectId, integrationId)),
      };
    });
    if (!state) return { ingested: 0, note: 'not_connected' };

    let secret: Secret | undefined;
    try {
      secret = (await loadSecret(projectId, integrationId, cfg, now))?.secret;
    } catch (err) {
      // The platform will not renew the token (revoked, app removed, access withdrawn): only a new sign-in helps, and the
      // card has to say so. Retrying every 15 minutes with no sign of it on the card would lose leads quietly.
      if (err instanceof LeadApiError && !isTransient(err)) {
        await markBroken(projectId, integrationId, driver.noteAccess);
        return { ingested: 0, note: `${driver.noteAccess}:1` };
      }
      throw err; // transient trouble: the job is retried and the cursor has not moved
    }
    const accountId = secret?.accountId;
    if (!secret || !accountId) return { ingested: 0, note: 'not_connected' };
    const formIds = state.forms.map((f) => f.externalFormId.slice(driver.formPrefix.length));
    // No form yet: nothing to ingest, and the cursor stays so a form connected later still gets the window behind it.
    if (formIds.length === 0) return { ingested: 0, note: 'no_forms' };

    const window = pollWindow({
      cursor: state.cursor,
      createdAt: state.integration.createdAt,
      now,
    });
    const connected = new Set(formIds);
    const units: (string | null)[] = driver.leadsBy === 'account' ? [null] : formIds;
    const sec = secret;
    const classify = async (err: unknown, at: 'unit' | 'lead') => {
      if (err instanceof LeadApiError) {
        if (err.kind === 'auth') {
          await markBroken(projectId, integrationId, driver.noteAccess);
          return { why: driver.noteAccess, stop: true };
        }
        const stop = driver.stopNote?.(err) ?? null;
        if (stop) {
          log.warn(
            { route: `${platform}.poll`, kind: err.kind, status: err.status },
            'leads not retrievable',
          );
          await markBroken(projectId, integrationId, stop);
          return { why: stop, stop: true };
        }
        log.warn(
          { route: `${platform}.poll`, kind: err.kind, status: err.status },
          'leads not retrievable',
        );
        return { why: err.kind === 'permission' ? 'leads_permission' : 'rejected' };
      }
      if (at === 'lead' && isPermanent(err)) {
        log.warn({ route: `${platform}.poll`, errorName: (err as Error).name }, 'lead skipped');
        return { why: 'item_error' };
      }
      throw err;
    };

    // The window is read one slice at a time. The cursor moves to the end of the last slice that was read IN FULL: a slice
    // that failed, was refused, or held more leads than one run reads stops the run there, and the next run starts from it,
    // so nothing beyond it is skipped. (A form the platform refused, a role taken away for a day, is read once allowed.)
    // Only a lead the ingest itself refuses is let go, so one bad lead cannot hold the cursor back for good.
    let ingested = 0;
    const skipped: Skips = {};
    let doneUntil: Date | null = null;
    let transient: unknown | null = null;
    let stopped = false;
    for (const slice of sliceWindow(window)) {
      const out = await pollForms<string | null, PlatformLead>({
        units,
        fetch: async (formId) => {
          const got = await driver.leads(sec, { accountId, formId, window: slice });
          return {
            items: got.leads.filter((l) => connected.has(l.formId)),
            ...(got.truncated ? { incomplete: 'truncated' } : {}),
          };
        },
        ingest: (lead) => ingestOne(projectId, integrationId, lead),
        isTransient,
        classify,
      });
      ingested += out.ingested;
      for (const [why, n] of Object.entries(out.skipped)) skipped[why] = (skipped[why] ?? 0) + n;
      if (out.stopped) {
        stopped = true;
        break;
      }
      if (out.transient) {
        transient = out.transient;
        break;
      }
      if (Object.keys(out.skipped).some((why) => why !== 'item_error')) break;
      doneUntil = slice.to;
    }
    if (stopped) return { ingested, note: noteOf(skipped) };
    const finished = doneUntil;
    if (finished) {
      await withSystem(projectId, (tx) =>
        writeCursor(tx, ring, ref(projectId, integrationId), finished),
      );
    }
    if (transient) throw transient; // the job retries; what was read stays read, and the cursor is where the run got to
    return { ingested, note: noteOf(skipped) };
  };

  // ---- 4. health -----------------------------------------------------------------------------------------------------

  type Result = { status: HealthState; note: string | null };

  /** A cheap read of our own tables (safe every 5 minutes). `sticky` keeps a stored access failure. */
  const readHealth = async (
    r: { projectId: string; integrationId: string },
    cfg: ConnectConfig,
    now: Date,
    sticky: boolean,
  ): Promise<Result> => {
    const ring = cfg.ring;
    const { projectId, integrationId } = r;
    const state = await withSystem(projectId, async (tx) => {
      const [integration] = await tx
        .select()
        .from(integrations)
        .where(eq(integrations.id, integrationId));
      if (!integration || integration.status === 'not_connected') return null;
      if (!ring) return { integration, token: null };
      return {
        integration,
        token: await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF }),
      };
    });
    if (!state) return { status: 'not_connected', note: null };
    const { integration, token } = state;
    const held = new Set<string>([driver.noteAccess, ...(driver.heldNotes ?? [])]);
    if (
      sticky &&
      integration.status === 'broken' &&
      integration.note !== null &&
      held.has(integration.note)
    ) {
      return { status: 'broken', note: integration.note };
    }
    if (!token || !openSecret(token.value).accountId)
      return { status: 'not_connected', note: null };
    return worstOf<Result>([
      healthOfExpiry(token.expiresAt, now),
      quietHealth(integration.lastDataAt, integration.createdAt, now),
    ]);
  };
  const health: AccountFormsSlots['health'] = (r, cfg, now = new Date()) =>
    readHealth(r, cfg, now, true);

  /**
   * The platform probe, about once an hour: the ad account list with the stored token. A refused token is `broken`; the
   * platform being down proves nothing. Skips (returns the database read) unless the connection is in `live` mode with a token.
   */
  const refresh: AccountFormsSlots['refresh'] = async (r, cfg): Promise<AdapterHealth> => {
    const app = driver.enabled(cfg);
    const { projectId, integrationId } = r;
    const live = await withSystem(projectId, async (tx) => {
      const [integration] = await tx
        .select({ mode: integrations.mode })
        .from(integrations)
        .where(eq(integrations.id, integrationId));
      return integration?.mode === 'live';
    });
    if (!app || !live) return health(r, cfg);
    try {
      const loaded = await loadSecret(projectId, integrationId, cfg, new Date());
      if (!loaded) return health(r, cfg);
      await driver.accounts(app, loaded.secret);
    } catch (err) {
      if (!(err instanceof LeadApiError)) throw err;
      if (err.kind === 'auth') return { status: 'broken', note: driver.noteAccess };
      const stop = driver.stopNote?.(err);
      if (stop) {
        await markBroken(projectId, integrationId, stop);
        return { status: 'broken', note: stop };
      }
      // permission, rate limit, the platform down: not proof the token is bad. Leave the connection as it is.
      return health(r, cfg);
    }
    return readHealth(r, cfg, new Date(), false);
  };

  return { oauth, choices, saveChoices, poll, health, refresh };
}
