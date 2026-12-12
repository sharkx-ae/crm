import { and, eq } from 'drizzle-orm';
import type { Keyring } from '../../lib/crypto/index.ts';
import type { GoogleEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { createLogger } from '../../lib/log/index.ts';
import { queuePolicies } from '../../lib/queue/policy.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { findIntegration, getToken, putToken } from '../integrations/connect/store.ts';
import { refreshAccessTokenInfo } from '../integrations/google/oauth.ts';
import { integrationTokens } from '../integrations/hub/schema.ts';
import { leads } from '../leads/schema.ts';
import {
  buildGoogleEvent,
  classifyGoogle,
  DataManagerError,
  type GoogleEvent,
  postGoogleEvent,
  postGoogleEvents,
} from './google/data-manager.ts';
import {
  buildEvent,
  buildUserData,
  type CapiConfig,
  type CapiEvent,
  classify,
  postEvent,
  postEvents,
} from './meta-capi.ts';
import { conversionEvents, conversionMappings } from './schema.ts';

// `conversion.send` (F11a Meta, F11b Google). One pending row → one platform call, exactly once.
//
// Claim: the row is read with `FOR UPDATE SKIP LOCKED` and the lock is held for the whole call, so a second worker or a
// replayed job finds nothing to do (and a crashed worker releases the lock with its connection: the sweep re-queues the
// row). `unique(lead_id, status_seq, platform)` makes one row per change, and `event_id` = the row id lets Meta drop a
// resend that slipped through after a lost commit.
const log = createLogger('info', { service: 'worker' });

/** pg-boss retries (`retryLimit`) plus the first run. A swept job restarts pg-boss's counter, so the row keeps its own. */
export const MAX_ATTEMPTS = queuePolicies['conversion.send'].retryLimit + 1;
/** Meta refuses an event_time older than 7 days: such a row ends as failed here, with a readable reason, unsent. */
export const MAX_EVENT_AGE_MS = 7 * 24 * 3_600_000;

export type SendDeps = {
  capi: CapiConfig;
  /** The Google OAuth client (F6); null when Google is not set up: Google rows are then skipped as `no google account`. */
  google?: GoogleEnv | null;
  ring: Keyring | null;
  testEventCode?: string | undefined;
  now?: () => Date;
  /** pg-boss `retryCount` of this run. */
  retryCount: number;
};

export type SendResult =
  | { result: 'sent' | 'skipped' | 'failed' | 'final' | 'busy'; reason?: string }
  | { result: 'retry'; reason: string; error: unknown };

/** Lease window while an outbound HTTP call is in flight outside a DB transaction. */
const CLAIM_LEASE_MS = 60_000;
const IN_FLIGHT_MARKER = 'in_flight';

/** Runs one job. Resolves normally unless the send should be retried: then it throws AFTER the row is committed. */
export async function sendConversion(
  data: { conversionEventId: string; projectId: string },
  deps: SendDeps,
): Promise<SendResult> {
  const now = (deps.now ?? (() => new Date()))();
  // Tx 1: short claim & read transaction (no outbound HTTP held inside a DB tx).
  const claimed = await withSystem(data.projectId, (tx) => claim(tx, data, deps, now));
  if (claimed.kind === 'done') {
    if (claimed.outcome.result === 'retry') {
      throw claimed.outcome.error;
    }
    if (claimed.outcome.result === 'failed' && claimed.outcome.reason === 'attempts_exhausted') {
      await alert();
    }
    return claimed.outcome;
  }

  // Execute external HTTP call outside any DB transaction.
  let sendErr: unknown = null;
  let failed = false;
  let refreshedGoogleToken: RefreshedGoogleToken | null = null;
  try {
    refreshedGoogleToken = (await claimed.prepared.send()) ?? null;
  } catch (err) {
    failed = true;
    sendErr = err;
  }

  // Tx 2: short write transaction to record final/retrying state (and persist any refreshed Google access token).
  const outcome = await withSystem(data.projectId, async (tx) => {
    if (refreshedGoogleToken && deps.ring) {
      await putToken(tx, deps.ring, {
        projectId: data.projectId,
        integrationId: refreshedGoogleToken.integrationId,
        accountRef: GOOGLE_ACCESS_REF,
        value: refreshedGoogleToken.accessToken,
        expiresAt: refreshedGoogleToken.expiresAt,
      });
    }
    return recordOutcome(tx, {
      rowId: claimed.rowId,
      platform: claimed.platform,
      attempts: claimed.attempts,
      now,
      failed,
      sendErr,
      classify: claimed.prepared.classify,
      retryCount: deps.retryCount,
    });
  });

  if (outcome.result === 'retry') {
    log.info('conversion retry', { eventId: data.conversionEventId, reason: outcome.reason });
    throw outcome.error;
  }
  if (outcome.result === 'failed' && outcome.reason === 'attempts_exhausted') await alert();
  return outcome;
}

type ClaimResult =
  | { kind: 'done'; outcome: SendResult }
  | {
      kind: 'claimed';
      rowId: string;
      platform: string;
      attempts: number;
      prepared: Exclude<Prepared, { skip: string }>;
    };

async function claim(
  tx: Tx,
  data: { conversionEventId: string; projectId: string },
  deps: SendDeps,
  now: Date,
): Promise<ClaimResult> {
  const { projectId } = data;

  const [row] = await tx
    .select()
    .from(conversionEvents)
    .where(
      and(
        eq(conversionEvents.id, data.conversionEventId),
        eq(conversionEvents.projectId, projectId),
      ),
    )
    .for('update', { skipLocked: true });
  if (!row) return { kind: 'done', outcome: { result: 'busy' } }; // locked by another claim, or not this client's
  if (row.state !== 'pending' && row.state !== 'retrying') {
    return { kind: 'done', outcome: { result: 'final' } };
  }
  if (
    row.lastError === IN_FLIGHT_MARKER &&
    row.lastAttemptAt &&
    now.getTime() - row.lastAttemptAt.getTime() < CLAIM_LEASE_MS
  ) {
    // Another worker is mid-HTTP; completing as busy would leave the row until sweep — retry instead.
    return {
      kind: 'done',
      outcome: { result: 'retry', reason: 'in_flight', error: new Error('conversion_in_flight') },
    };
  }

  const finish = async (
    state: 'sent' | 'skipped' | 'failed',
    lastError: string | null,
    extra: { attempts?: number; sentAt?: Date } = {},
  ) => {
    await tx
      .update(conversionEvents)
      .set({ state, lastError, ...extra })
      .where(eq(conversionEvents.id, row.id));
    log.info(`conversion ${state}`, { eventId: row.id, platform: row.platform, reason: lastError });
  };
  const skip = async (reason: string): Promise<ClaimResult> => {
    await finish('skipped', reason);
    return { kind: 'done', outcome: { result: 'skipped', reason } };
  };

  if (row.attempts >= MAX_ATTEMPTS) {
    await finish('failed', 'attempts_exhausted');
    return { kind: 'done', outcome: { result: 'failed', reason: 'attempts_exhausted' } };
  }

  const [lead] = await tx
    .select({
      isTest: leads.isTest,
      source: leads.source,
      externalId: leads.externalId,
      attribution: leads.attribution,
      createdAt: leads.createdAt,
      phone: contacts.phoneE164,
      email: contacts.email,
    })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .where(and(eq(leads.id, row.leadId), eq(leads.projectId, projectId)));
  if (!lead) return skip('lead_missing');
  if (lead.isTest) return skip('test lead');

  // The mapping can be switched off after the row was queued; its event name or conversion action is read now.
  const [mapping] = await tx
    .select({
      metaEvent: conversionMappings.metaEvent,
      googleEvent: conversionMappings.googleEvent,
      enabled: conversionMappings.enabled,
    })
    .from(conversionMappings)
    .where(
      and(eq(conversionMappings.projectId, projectId), eq(conversionMappings.status, row.status)),
    );
  const prepared =
    row.platform === 'meta'
      ? await prepareMeta(tx, { row, lead, mapping, projectId, deps })
      : await prepareGoogle(tx, { row, lead, mapping, projectId, deps });
  if ('skip' in prepared) return skip(prepared.skip);

  // Meta refuses an event_time older than 7 days (Google's limit is unconfirmed: its answer decides).
  if (prepared.maxAgeMs && now.getTime() - row.createdAt.getTime() > prepared.maxAgeMs) {
    await finish('failed', 'event_too_old');
    return { kind: 'done', outcome: { result: 'failed', reason: 'event_too_old' } };
  }

  const attempts = row.attempts + 1;
  await tx
    .update(conversionEvents)
    .set({ attempts, lastAttemptAt: now, state: 'retrying', lastError: IN_FLIGHT_MARKER })
    .where(eq(conversionEvents.id, row.id));

  return { kind: 'claimed', rowId: row.id, platform: row.platform, attempts, prepared };
}

async function recordOutcome(
  tx: Tx,
  o: {
    rowId: string;
    platform: string;
    attempts: number;
    now: Date;
    failed: boolean;
    sendErr: unknown;
    classify: (err: unknown) => { retry: boolean; code: string };
    retryCount: number;
  },
): Promise<SendResult> {
  const finish = async (
    state: 'sent' | 'failed',
    lastError: string | null,
    extra: { attempts?: number; sentAt?: Date } = {},
  ) => {
    // Never overwrite a row another worker already marked sent (slow HTTP past the claim lease).
    const updated = await tx
      .update(conversionEvents)
      .set({ state, lastError, ...extra })
      .where(and(eq(conversionEvents.id, o.rowId), eq(conversionEvents.state, 'retrying')))
      .returning({ id: conversionEvents.id });
    if (updated.length === 0 && state === 'sent') {
      log.info('conversion sent skipped stale claim', { eventId: o.rowId, platform: o.platform });
      return;
    }
    log.info(`conversion ${state}`, { eventId: o.rowId, platform: o.platform, reason: lastError });
  };

  if (o.failed) {
    const c = o.classify(o.sendErr);
    if (!c.retry) {
      await finish('failed', c.code, { attempts: o.attempts });
      return { result: 'failed', reason: c.code };
    }
    const lastRun = o.retryCount >= queuePolicies['conversion.send'].retryLimit;
    if (lastRun || o.attempts >= MAX_ATTEMPTS) {
      await finish('failed', c.code, { attempts: o.attempts });
      // pg-boss's last run: rethrow, runJob reports it (one rate-limited alert). Otherwise the row ran out of attempts
      // across swept jobs: runJob would not alert (retryCount is low), so this handler does, and the job ends here.
      return lastRun
        ? { result: 'retry', reason: c.code, error: o.sendErr }
        : { result: 'failed', reason: 'attempts_exhausted' };
    }
    await tx
      .update(conversionEvents)
      .set({ state: 'retrying', lastError: c.code })
      .where(and(eq(conversionEvents.id, o.rowId), eq(conversionEvents.state, 'retrying')));
    return { result: 'retry', reason: c.code, error: o.sendErr };
  }

  await finish('sent', null, { attempts: o.attempts, sentAt: o.now });
  return { result: 'sent' };
}

type Row = typeof conversionEvents.$inferSelect;
type LeadFacts = {
  source: string;
  externalId: string | null;
  attribution: Record<string, string | undefined>;
  createdAt: Date;
  phone: string | null;
  email: string | null;
};
type Mapping =
  | { metaEvent: string | null; googleEvent: string | null; enabled: boolean }
  | undefined;
type Ctx = { row: Row; lead: LeadFacts; mapping: Mapping; projectId: string; deps: SendDeps };
type RefreshedGoogleToken = {
  integrationId: string;
  accessToken: string;
  expiresAt: Date;
};

/** A platform's answer to "can this row be sent": a skip reason, or the call to make and how to read its failure. */
type Prepared =
  | { skip: string }
  | {
      send: () => Promise<RefreshedGoogleToken | undefined>;
      classify: (err: unknown) => { retry: boolean; code: string };
      maxAgeMs?: number;
      batch?:
        | {
            platform: 'meta';
            groupKey: string;
            datasetId: string;
            token: string;
            event: CapiEvent;
          }
        | {
            platform: 'google';
            groupKey: string;
            account: GoogleAccount;
            conversionActionId: string;
            event: GoogleEvent;
          };
    };

async function prepareMeta(tx: Tx, c: Ctx): Promise<Prepared> {
  const { row, lead, mapping, projectId, deps } = c;
  if (!mapping?.enabled || !mapping.metaEvent) return { skip: 'mapping disabled' };
  const userData = buildUserData({
    email: lead.email,
    phoneE164: lead.phone,
    leadId: lead.source === 'meta' ? lead.externalId : null,
    fbclid: lead.attribution.fbclid ?? null,
    leadCreatedAt: lead.createdAt,
  });
  if (!userData) return { skip: 'no identifier' };
  const dataset = await datasetOf(tx, projectId, deps.ring);
  if (!dataset) return { skip: 'no dataset' };
  const event = buildEvent({
    eventName: mapping.metaEvent,
    eventId: row.id,
    changedAt: row.createdAt, // written in the status change's own transaction
    userData,
  });
  return {
    send: async () => {
      await postEvent(deps.capi, {
        datasetId: dataset.datasetId,
        token: dataset.token,
        event,
        testEventCode: deps.testEventCode,
      });
      return undefined;
    },
    classify,
    maxAgeMs: MAX_EVENT_AGE_MS,
    batch: {
      platform: 'meta',
      groupKey: dataset.datasetId,
      datasetId: dataset.datasetId,
      token: dataset.token,
      event,
    },
  };
}

// The token row Google's connect flow writes: the long-lived refresh token (F6). The constant is not exported there.
const GOOGLE_OAUTH_REF = 'oauth';
/** Cached short-lived Google access token (~1h TTL) encrypted in `integration_tokens`. */
const GOOGLE_ACCESS_REF = 'oauth_access';
const GOOGLE_TOKEN_RENEW_BEFORE_MS = 5 * 60_000;

type GoogleAccount = {
  integrationId: string;
  customerId: string;
  refreshToken: string;
  cachedAccessToken: string | null;
  env: GoogleEnv;
};

async function prepareGoogle(tx: Tx, c: Ctx): Promise<Prepared> {
  const { row, lead, mapping, projectId, deps } = c;
  const now = (deps.now ?? (() => new Date()))();
  // For Google the mapping's `google_event` is the id of the client's conversion action.
  if (!mapping?.enabled || !mapping.googleEvent) return { skip: 'mapping disabled' };
  if (!/^\d{1,20}$/.test(mapping.googleEvent)) return { skip: 'no conversion action' };
  const event = buildGoogleEvent({
    eventId: row.id,
    changedAt: row.createdAt,
    identity: { email: lead.email, phoneE164: lead.phone, gclid: lead.attribution.gclid ?? null },
  });
  if (!event) return { skip: 'no identifier' };
  const account = await googleAccountOf(tx, projectId, deps, now);
  if (!account) return { skip: 'no google account' };
  const conversionActionId = mapping.googleEvent;
  return {
    send: async () => {
      let accessToken = account.cachedAccessToken;
      let refreshed: RefreshedGoogleToken | undefined;
      const usedCache = Boolean(accessToken);
      if (!accessToken) {
        const fresh = await refreshAccessTokenInfo(account.env, account.refreshToken, now);
        accessToken = fresh.accessToken;
        refreshed = {
          integrationId: account.integrationId,
          accessToken: fresh.accessToken,
          expiresAt: fresh.expiresAt,
        };
      }
      try {
        await postGoogleEvent({
          accessToken,
          destination: { customerId: account.customerId, conversionActionId },
          event,
        });
      } catch (err) {
        // Stale cached access token: refresh once and retry instead of permanently failing for ~55 minutes.
        if (
          usedCache &&
          err instanceof DataManagerError &&
          err.kind === 'rejected' &&
          err.status === 401
        ) {
          const fresh = await refreshAccessTokenInfo(account.env, account.refreshToken, now);
          accessToken = fresh.accessToken;
          refreshed = {
            integrationId: account.integrationId,
            accessToken: fresh.accessToken,
            expiresAt: fresh.expiresAt,
          };
          await postGoogleEvent({
            accessToken,
            destination: { customerId: account.customerId, conversionActionId },
            event,
          });
        } else {
          throw err;
        }
      }
      return refreshed;
    },
    classify: classifyGoogle,
    batch: {
      platform: 'google',
      groupKey: `${account.customerId}:${conversionActionId}`,
      account,
      conversionActionId,
      event,
    },
  };
}

/** The client's Ads customer id (typed in the hub, kept in the connection label) and its opened tokens. */
async function googleAccountOf(
  tx: Tx,
  projectId: string,
  deps: SendDeps,
  now: Date,
): Promise<GoogleAccount | null> {
  if (!deps.ring || !deps.google) return null;
  const integration = await findIntegration(tx, projectId, 'google');
  if (!integration || integration.status === 'not_connected') return null;
  const customerId = integration.accountLabel?.split(' · ')[1]?.replaceAll('-', '').trim();
  if (!customerId || !/^\d{10}$/.test(customerId)) return null;
  const token = await getToken(tx, deps.ring, {
    projectId,
    integrationId: integration.id,
    accountRef: GOOGLE_OAUTH_REF,
  });
  if (!token) return null;
  const cached = await getToken(tx, deps.ring, {
    projectId,
    integrationId: integration.id,
    accountRef: GOOGLE_ACCESS_REF,
  });
  const cachedAccessToken =
    cached?.expiresAt && cached.expiresAt.getTime() - now.getTime() > GOOGLE_TOKEN_RENEW_BEFORE_MS
      ? cached.value
      : null;
  return {
    integrationId: integration.id,
    customerId,
    refreshToken: token.value,
    cachedAccessToken,
    env: deps.google,
  };
}

/**
 * Batched conversion sender per `(projectId, platform)`. Claims each row in Tx 1, groups by destination
 * (`datasetId` for Meta, `conversionActionId` for Google) to send one HTTP request per group outside any DB tx,
 * and records every row's outcome (`sent` vs `retrying`/`failed`) in Tx 2. Preserves `event_id` idempotency.
 */
export async function sendConversionBatch(
  data: { projectId: string; conversionEventIds: string[] },
  deps: SendDeps,
): Promise<Map<string, SendResult>> {
  const now = (deps.now ?? (() => new Date()))();
  const results = new Map<string, SendResult>();
  if (data.conversionEventIds.length === 0) return results;

  const claimed: Extract<ClaimResult, { kind: 'claimed' }>[] = [];
  await withSystem(data.projectId, async (tx) => {
    for (const conversionEventId of data.conversionEventIds) {
      const c = await claim(tx, { conversionEventId, projectId: data.projectId }, deps, now);
      if (c.kind === 'done') {
        results.set(conversionEventId, c.outcome);
      } else {
        claimed.push(c);
      }
    }
  });

  if (claimed.length === 0) return results;

  // Group by platform + destination so one HTTP call carries all events for that destination.
  const groups = new Map<string, Extract<ClaimResult, { kind: 'claimed' }>[]>();
  for (const item of claimed) {
    const key = item.prepared.batch
      ? `${item.prepared.batch.platform}:${item.prepared.batch.groupKey}`
      : `single:${item.rowId}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  let refreshedGoogleToken: RefreshedGoogleToken | null = null;
  const outcomes = new Map<string, { failed: boolean; sendErr: unknown }>();

  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const batch = first.prepared.batch;
    try {
      if (batch?.platform === 'meta') {
        const events = group
          .map((g) => (g.prepared.batch?.platform === 'meta' ? g.prepared.batch.event : null))
          .filter((e): e is CapiEvent => e !== null);
        for (let i = 0; i < events.length; i += 1000) {
          await postEvents(deps.capi, {
            datasetId: batch.datasetId,
            token: batch.token,
            events: events.slice(i, i + 1000),
            testEventCode: deps.testEventCode,
          });
        }
      } else if (batch?.platform === 'google') {
        let accessToken = refreshedGoogleToken?.accessToken ?? batch.account.cachedAccessToken;
        if (!accessToken) {
          const fresh = await refreshAccessTokenInfo(
            batch.account.env,
            batch.account.refreshToken,
            now,
          );
          accessToken = fresh.accessToken;
          refreshedGoogleToken = {
            integrationId: batch.account.integrationId,
            accessToken: fresh.accessToken,
            expiresAt: fresh.expiresAt,
          };
        }
        const events = group
          .map((g) => (g.prepared.batch?.platform === 'google' ? g.prepared.batch.event : null))
          .filter((e): e is GoogleEvent => e !== null);
        for (let i = 0; i < events.length; i += 2000) {
          await postGoogleEvents({
            accessToken,
            destination: {
              customerId: batch.account.customerId,
              conversionActionId: batch.conversionActionId,
            },
            events: events.slice(i, i + 2000),
          });
        }
      } else {
        await first.prepared.send();
      }
      for (const item of group) outcomes.set(item.rowId, { failed: false, sendErr: null });
    } catch (err) {
      // On whole-batch failure with multiple items, fall back to per-event sends so one bad row
      // does not permanently fail healthy siblings.
      if (group.length > 1) {
        for (const item of group) {
          try {
            const token = await item.prepared.send();
            if (token) refreshedGoogleToken = token;
            outcomes.set(item.rowId, { failed: false, sendErr: null });
          } catch (itemErr) {
            outcomes.set(item.rowId, { failed: true, sendErr: itemErr });
          }
        }
      } else {
        for (const item of group) outcomes.set(item.rowId, { failed: true, sendErr: err });
      }
    }
  }

  let shouldAlert = false;
  await withSystem(data.projectId, async (tx) => {
    if (refreshedGoogleToken && deps.ring) {
      await putToken(tx, deps.ring, {
        projectId: data.projectId,
        integrationId: refreshedGoogleToken.integrationId,
        accountRef: GOOGLE_ACCESS_REF,
        value: refreshedGoogleToken.accessToken,
        expiresAt: refreshedGoogleToken.expiresAt,
      });
    }
    for (const item of claimed) {
      const o = outcomes.get(item.rowId) ?? { failed: true, sendErr: new Error('missing_outcome') };
      const res = await recordOutcome(tx, {
        rowId: item.rowId,
        platform: item.platform,
        attempts: item.attempts,
        now,
        failed: o.failed,
        sendErr: o.sendErr,
        classify: item.prepared.classify,
        retryCount: deps.retryCount,
      });
      results.set(item.rowId, res);
      if (res.result === 'failed' && res.reason === 'attempts_exhausted') shouldAlert = true;
    }
  });
  if (shouldAlert) await alert();
  return results;
}

async function alert(): Promise<void> {
  await reportError({
    source: 'job',
    fingerprint: 'job:conversion.send:outbox',
    message: 'conversion.send gave up on a row (attempts exhausted)',
  });
}

/** The client's dataset id (the token row's account_ref) and its opened token, or null. Inside withSystem(projectId). */
async function datasetOf(
  tx: Tx,
  projectId: string,
  ring: Keyring | null,
): Promise<{ datasetId: string; token: string } | null> {
  if (!ring) return null;
  const integration = await findIntegration(tx, projectId, 'meta_capi');
  if (!integration) return null;
  const [ref] = await tx
    .select({ accountRef: integrationTokens.accountRef })
    .from(integrationTokens)
    .where(
      and(
        eq(integrationTokens.integrationId, integration.id),
        eq(integrationTokens.projectId, projectId),
      ),
    );
  if (!ref) return null;
  const token = await getToken(tx, ring, {
    projectId,
    integrationId: integration.id,
    accountRef: ref.accountRef,
  });
  return token ? { datasetId: ref.accountRef, token: token.value } : null;
}
