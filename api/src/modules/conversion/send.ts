import { and, eq } from 'drizzle-orm';
import type { Keyring } from '../../lib/crypto/index.ts';
import type { GoogleEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { createLogger } from '../../lib/log/index.ts';
import { queuePolicies } from '../../lib/queue/policy.ts';
import { type Tx, withSystem } from '../../lib/tenant/index.ts';
import { contacts } from '../contacts/schema.ts';
import { findIntegration, getToken } from '../integrations/connect/store.ts';
import { refreshAccessToken } from '../integrations/google/oauth.ts';
import { integrationTokens } from '../integrations/hub/schema.ts';
import { leads } from '../leads/schema.ts';
import { buildGoogleEvent, classifyGoogle, postGoogleEvent } from './google/data-manager.ts';
import { buildEvent, buildUserData, type CapiConfig, classify, postEvent } from './meta-capi.ts';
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

/** Runs one job. Resolves normally unless the send should be retried: then it throws AFTER the row is committed. */
export async function sendConversion(
  data: { conversionEventId: string; projectId: string },
  deps: SendDeps,
): Promise<SendResult> {
  const outcome = await withSystem(data.projectId, (tx) => run(tx, data, deps));
  if (outcome.result === 'retry') {
    log.info('conversion retry', { eventId: data.conversionEventId, reason: outcome.reason });
    throw outcome.error;
  }
  if (outcome.result === 'failed' && outcome.reason === 'attempts_exhausted') await alert();
  return outcome;
}

async function run(
  tx: Tx,
  data: { conversionEventId: string; projectId: string },
  deps: SendDeps,
): Promise<SendResult> {
  const now = (deps.now ?? (() => new Date()))();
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
  if (!row) return { result: 'busy' }; // locked by another worker, or not this client's
  if (row.state !== 'pending' && row.state !== 'retrying') return { result: 'final' };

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
  const skip = async (reason: string): Promise<SendResult> => {
    await finish('skipped', reason);
    return { result: 'skipped', reason };
  };

  if (row.attempts >= MAX_ATTEMPTS) {
    await finish('failed', 'attempts_exhausted');
    return { result: 'failed', reason: 'attempts_exhausted' };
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
    return { result: 'failed', reason: 'event_too_old' };
  }

  const attempts = row.attempts + 1;
  await tx
    .update(conversionEvents)
    .set({ attempts, lastAttemptAt: now })
    .where(eq(conversionEvents.id, row.id));
  try {
    await prepared.send();
  } catch (err) {
    const c = prepared.classify(err);
    if (!c.retry) {
      await finish('failed', c.code, { attempts });
      return { result: 'failed', reason: c.code };
    }
    const lastRun = deps.retryCount >= queuePolicies['conversion.send'].retryLimit;
    if (lastRun || attempts >= MAX_ATTEMPTS) {
      await finish('failed', c.code, { attempts });
      // pg-boss's last run: rethrow, runJob reports it (one rate-limited alert). Otherwise the row ran out of attempts
      // across swept jobs: runJob would not alert (retryCount is low), so this handler does, and the job ends here.
      return lastRun
        ? { result: 'retry', reason: c.code, error: err }
        : { result: 'failed', reason: 'attempts_exhausted' };
    }
    await tx
      .update(conversionEvents)
      .set({ state: 'retrying', lastError: c.code })
      .where(eq(conversionEvents.id, row.id));
    return { result: 'retry', reason: c.code, error: err };
  }
  await finish('sent', null, { attempts, sentAt: now });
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
/** A platform's answer to "can this row be sent": a skip reason, or the call to make and how to read its failure. */
type Prepared =
  | { skip: string }
  | {
      send: () => Promise<void>;
      classify: (err: unknown) => { retry: boolean; code: string };
      maxAgeMs?: number;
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
    send: () =>
      postEvent(deps.capi, {
        datasetId: dataset.datasetId,
        token: dataset.token,
        event,
        testEventCode: deps.testEventCode,
      }),
    classify,
    maxAgeMs: MAX_EVENT_AGE_MS,
  };
}

// The token row Google's connect flow writes: the long-lived refresh token (F6). The constant is not exported there.
const GOOGLE_OAUTH_REF = 'oauth';

async function prepareGoogle(tx: Tx, c: Ctx): Promise<Prepared> {
  const { row, lead, mapping, projectId, deps } = c;
  // For Google the mapping's `google_event` is the id of the client's conversion action.
  if (!mapping?.enabled || !mapping.googleEvent) return { skip: 'mapping disabled' };
  if (!/^\d{1,20}$/.test(mapping.googleEvent)) return { skip: 'no conversion action' };
  const event = buildGoogleEvent({
    eventId: row.id,
    changedAt: row.createdAt,
    identity: { email: lead.email, phoneE164: lead.phone, gclid: lead.attribution.gclid ?? null },
  });
  if (!event) return { skip: 'no identifier' };
  const account = await googleAccountOf(tx, projectId, deps);
  if (!account) return { skip: 'no google account' };
  const conversionActionId = mapping.googleEvent;
  return {
    send: async () => {
      const accessToken = await refreshAccessToken(account.env, account.refreshToken);
      await postGoogleEvent({
        accessToken,
        destination: { customerId: account.customerId, conversionActionId },
        event,
      });
    },
    classify: classifyGoogle,
  };
}

/** The client's Ads customer id (typed in the hub, kept in the connection label) and its opened refresh token. */
async function googleAccountOf(
  tx: Tx,
  projectId: string,
  deps: SendDeps,
): Promise<{ customerId: string; refreshToken: string; env: GoogleEnv } | null> {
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
  return token ? { customerId, refreshToken: token.value, env: deps.google } : null;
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
