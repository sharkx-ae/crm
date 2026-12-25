import { and, eq, inArray } from 'drizzle-orm';
import type { HealthState } from '../../contracts/common.ts';
import type { WaHealthReason } from '../../contracts/whatsapp.ts';
import { type Keyring, openToken } from '../../lib/crypto/index.ts';
import { getCryptoEnv, getMetaEnv, type MetaEnv } from '../../lib/env.ts';
import { reportError } from '../../lib/errors/index.ts';
import { createLogger } from '../../lib/log/index.ts';
import type { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { emitChange, type Tx, withSystem } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { integrations, integrationTokens } from '../integrations/hub/schema.ts';
import { sendConnectionIssue } from './alerts.ts';
import { debugToken, GraphError, getPhoneNumber } from './graph.ts';
import type { ParsedAccountUpdate } from './payload.ts';
import { waNumbers } from './schema.ts';

// F3b (plan §6.5, §7.6 to §7.8): the health of each WhatsApp number, and the roll-up the hub shows. Health is per number,
// so one number in trouble never drags the others down; `integrations.status` for WhatsApp is the worst of its numbers.
// Nothing here carries a phone number, a name or a message: reason codes, ids and counts only. Tokens are opened in
// `whatsappRefresh` only, inside the function that makes the Graph call.

export type WaHealth = { status: HealthState; note?: string };

const log = createLogger('info', { service: 'worker' });

// Worst first. `not_connected` sits between needs_attention and connected, like the hub's own order.
const RANK: Record<HealthState, number> = {
  broken: 0,
  needs_attention: 1,
  not_connected: 2,
  connected: 3,
};
const worse = (a: HealthState, b: HealthState): boolean => RANK[a] < RANK[b];

/** English sentence for the hub card (`integrations.note`). Not translatable yet (plan R9); the number list uses the codes. */
export const healthNote = (reason: WaHealthReason): string =>
  ({
    disconnected:
      'A number was disconnected from the WhatsApp Business app. Reconnect it to receive new messages.',
    re_registered:
      'A number was registered again on another device. Reconnect it to receive new messages.',
    number_changed: 'A number was changed. Reconnect it to receive new messages.',
    downgraded:
      'A number was moved to the consumer WhatsApp app. Reconnect it to receive new messages.',
    inactivity:
      'The WhatsApp Business app was not opened for about 14 days, so the link was dropped. Reconnect the number.',
    companion_inactivity:
      'A linked device was inactive for about 30 days. Check the connection and reconnect if needed.',
    offboarded:
      'A number was offboarded from the connection. Reconnect it to receive new messages.',
    restricted: 'WhatsApp restricted a number. Check the account in WhatsApp Manager.',
    deleted: 'A WhatsApp account was deleted. Connect a number again.',
    token_rejected: 'WhatsApp rejected the connection. Reconnect the number.',
    token_expired: 'The WhatsApp connection expired. Reconnect the number.',
    token_expiring: 'The WhatsApp connection expires soon. Reconnect the number to renew it.',
    permission_removed:
      'A permission was removed from the WhatsApp connection. Reconnect the number.',
    disconnected_by_user:
      'A number was disconnected from the CRM. Reconnect it to receive new messages.',
  })[reason];

// ---- mapping (plan §7.7, §7.8) -----------------------------------------------------------------------------------

export type HealthTarget =
  | { kind: 'set'; health: 'needs_attention' | 'broken'; reason: WaHealthReason }
  /** `only` limits which reasons a recovery clears. Absent means every {@link RECOVERABLE} reason. */
  | { kind: 'recover'; only?: readonly WaHealthReason[] }
  | { kind: 'none' };

/** What the events say about the link. Only these reasons are cleared by a recovery event (plan §7.8). */
export const RECOVERABLE: readonly WaHealthReason[] = [
  'disconnected',
  're_registered',
  'number_changed',
  'offboarded',
  'inactivity',
  'companion_inactivity',
  'restricted',
];

const REMOVED: Record<string, WaHealthReason> = {
  ACCOUNT_DISCONNECTED: 'disconnected',
  USER_RE_REGISTERED: 're_registered',
  CHANGE_NUMBER: 'number_changed',
  BUSINESS_DOWNGRADE: 'downgraded',
  PRIMARY_INACTIVITY: 'inactivity',
  COMPANION_INACTIVITY: 'companion_inactivity',
};

/**
 * `account_update` event → health target. A removal with no (or an unknown) reason is `disconnected`: the conservative
 * reading. `DISABLED_UPDATE` with the ban state REINSTATE lifts a restriction only: it does not clear a disconnect,
 * an inactivity or any other recoverable reason (ledger, T4 re-check).
 */
export function mapAccountEvent(
  e: Pick<ParsedAccountUpdate, 'event' | 'reason' | 'banState'>,
): HealthTarget {
  const set = (health: 'needs_attention' | 'broken', reason: WaHealthReason): HealthTarget => ({
    kind: 'set',
    health,
    reason,
  });
  switch (e.event) {
    case 'PARTNER_REMOVED':
      return set('needs_attention', (e.reason ? REMOVED[e.reason] : undefined) ?? 'disconnected');
    case 'ACCOUNT_OFFBOARDED':
      return set('needs_attention', 'offboarded');
    case 'ACCOUNT_RESTRICTION':
    case 'ACCOUNT_VIOLATION':
      return set('needs_attention', 'restricted');
    case 'DISABLED_UPDATE':
      return e.banState === 'REINSTATE'
        ? { kind: 'recover', only: ['restricted'] }
        : set('needs_attention', 'restricted');
    case 'ACCOUNT_DELETED':
      return set('broken', 'deleted');
    case 'ACCOUNT_RECONNECTED':
    case 'PARTNER_ADDED':
      return { kind: 'recover' };
    default:
      return { kind: 'none' };
  }
}

/** A Graph refusal while probing (plan §7.7, ledger A11: a guess from general Graph conventions). */
export function mapProbeRefusal(code: number | null, subcode: number | null): HealthTarget {
  if (code === 190) return { kind: 'set', health: 'broken', reason: 'token_rejected' };
  if (
    code === 10 ||
    (code !== null && code >= 200 && code <= 299) ||
    (code === 100 && subcode === 33)
  ) {
    return { kind: 'set', health: 'broken', reason: 'permission_removed' };
  }
  return { kind: 'none' };
}

// ---- transition ----------------------------------------------------------------------------------------------------

type Alert = {
  numberId: string;
  state: 'needs_attention' | 'broken';
  reason: WaHealthReason;
  healthAt: Date;
};

export type TransitionResult = {
  /** Numbers whose health or reason changed. */
  changed: number;
  status: HealthState;
  note: string | null;
};

/**
 * The hub's roll-up for this client: the worst number wins, with the note of that number's reason. Inside the caller's
 * transaction. No WhatsApp integration row (nothing connected yet) → nothing to update.
 */
export async function aggregateIntegrationHealth(
  tx: Tx,
  projectId: string,
): Promise<{ status: HealthState; note: string | null; integrationId: string | null }> {
  const [integration] = await tx
    .select({ id: integrations.id, status: integrations.status, note: integrations.note })
    .from(integrations)
    .where(and(eq(integrations.projectId, projectId), eq(integrations.platform, 'whatsapp')))
    .limit(1);
  const numbers = await tx
    .select({ health: waNumbers.health, reason: waNumbers.healthReason })
    .from(waNumbers)
    .where(eq(waNumbers.projectId, projectId));
  let status: HealthState = 'connected';
  let reason: string | null = null;
  for (const n of numbers) {
    if (worse(n.health, status)) {
      status = n.health;
      reason = n.reason;
    }
  }
  const note = status === 'connected' ? null : healthNoteOf(reason);
  if (integration && (integration.status !== status || integration.note !== note)) {
    await tx
      .update(integrations)
      .set({ status, note, updatedAt: new Date() })
      .where(eq(integrations.id, integration.id));
  }
  return { status, note, integrationId: integration?.id ?? null };
}

const healthNoteOf = (reason: string | null): string | null =>
  reason ? healthNote(reason as WaHealthReason) : null;

/**
 * Applies one target to the given numbers of one client, in one transaction: updates the number only if it changes, one
 * `wa_number.health_changed` audit row (system actor, ids and codes only), the hub roll-up and a `health` feed row. A
 * milder event never overwrites a worse state (a broken number stays broken), and a recovery only clears the reasons
 * that an event can clear. After the commit, a number that got worse raises the alert (bell and emails), at most three
 * times an hour per number.
 */
export async function applyHealthTransitions(
  projectId: string,
  numberIds: string[],
  target: HealthTarget,
  enqueue?: typeof defaultEnqueue,
): Promise<TransitionResult> {
  if (target.kind === 'none' || numberIds.length === 0) {
    const cur = await withSystem(projectId, (tx) => aggregateIntegrationHealth(tx, projectId));
    return { changed: 0, status: cur.status, note: cur.note };
  }
  const alerts: Alert[] = [];
  let changed = 0;
  const agg = await withSystem(projectId, async (tx) => {
    const rows = await tx
      .select({ id: waNumbers.id, health: waNumbers.health, reason: waNumbers.healthReason })
      .from(waNumbers)
      .where(and(eq(waNumbers.projectId, projectId), inArray(waNumbers.id, numberIds)))
      .for('no key update');
    for (const r of rows) {
      let to: HealthState;
      let reason: WaHealthReason | null;
      if (target.kind === 'recover') {
        const allowed = target.only ?? RECOVERABLE;
        if (r.health === 'connected' || !allowed.includes(r.reason as WaHealthReason)) continue;
        to = 'connected';
        reason = null;
      } else {
        // never soften: needs_attention does not replace broken
        if (r.health === 'broken' && target.health === 'needs_attention') continue;
        if (r.health === target.health && r.reason === target.reason) continue;
        to = target.health;
        reason = target.reason;
      }
      const at = new Date();
      await tx
        .update(waNumbers)
        .set({ health: to, healthReason: reason, healthAt: at })
        .where(eq(waNumbers.id, r.id));
      await audit(tx, {
        actor: { kind: 'system' },
        action: 'wa_number.health_changed',
        projectId,
        entity: 'wa_number',
        entityId: r.id,
        meta: { from: r.health, to, reason },
      });
      changed++;
      if (to !== 'connected' && worse(to, r.health) && reason) {
        alerts.push({
          numberId: r.id,
          state: to as 'needs_attention' | 'broken',
          reason,
          healthAt: at,
        });
      }
    }
    const rolled = await aggregateIntegrationHealth(tx, projectId);
    if (changed > 0 && rolled.integrationId) {
      await emitChange(tx, 'health', projectId, rolled.integrationId);
    }
    return rolled;
  });

  // After the commit: a failed alert never undoes a recorded health change.
  for (const a of alerts) {
    await sendConnectionIssue(projectId, agg.integrationId, a, enqueue).catch((err: unknown) =>
      reportError({
        source: 'job',
        fingerprint: 'wa.health:alert',
        message: err instanceof Error ? `${err.name}: ${err.message}` : 'alert failed',
        context: { projectId },
      }),
    );
  }
  return { changed, status: agg.status, note: agg.note };
}

// ---- F14a interface (plan §7.6) ------------------------------------------------------------------------------------------

const DAY = 86_400_000;

/**
 * DB only, cheap, safe every 5 minutes: the worst number health, plus the token's expiry (within 7 days is
 * `needs_attention` / `token_expiring`, past is `broken` / `token_expired`). No Graph call.
 * (Plan §7.6 passes the integration id alone; integrations are tenant rows, so the client id comes with it.)
 */
export async function whatsappHealth(
  ref: { projectId: string; integrationId: string },
  now: Date = new Date(),
): Promise<WaHealth> {
  return withSystem(ref.projectId, async (tx) => {
    const numbers = await tx
      .select({ health: waNumbers.health, reason: waNumbers.healthReason })
      .from(waNumbers)
      .where(eq(waNumbers.projectId, ref.projectId));
    const tokens = await tx
      .select({ expiresAt: integrationTokens.expiresAt })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, ref.integrationId));
    let status: HealthState = 'connected';
    let reason: WaHealthReason | null = null;
    for (const n of numbers) {
      if (worse(n.health, status)) {
        status = n.health;
        reason = n.reason as WaHealthReason | null;
      }
    }
    for (const t of tokens) {
      if (!t.expiresAt) continue;
      const left = t.expiresAt.getTime() - now.getTime();
      const [h, r]: [HealthState, WaHealthReason] | [null, null] =
        left <= 0
          ? ['broken', 'token_expired']
          : left <= 7 * DAY
            ? ['needs_attention', 'token_expiring']
            : [null, null];
      if (h && r && worse(h, status)) {
        status = h;
        reason = r;
      }
    }
    return status === 'connected' || !reason ? { status } : { status, note: healthNote(reason) };
  });
}

export type RefreshDeps = {
  meta?: MetaEnv | null;
  ring?: Keyring | null;
  enqueue?: typeof defaultEnqueue;
};

/**
 * Graph probe, for F14a to call about once an hour per integration (not every 5 minutes): per WABA, decrypt the token and
 * check it is valid and still holds `whatsapp_business_management` on that WABA, then per number check it is still on the
 * Business app. A refusal that means the client withdrew access marks only the numbers of that WABA; Meta being down
 * (timeout, 5xx) changes nothing. Skips an integration with no token (seed data) or not in live mode.
 */
export async function whatsappRefresh(
  ref: { projectId: string; integrationId: string },
  deps: RefreshDeps = {},
): Promise<WaHealth> {
  const { projectId, integrationId } = ref;
  const meta = deps.meta === undefined ? getMetaEnv() : deps.meta;
  const ring = deps.ring === undefined ? getCryptoEnv() : deps.ring;

  const work = await withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select({ mode: integrations.mode })
      .from(integrations)
      .where(and(eq(integrations.id, integrationId), eq(integrations.projectId, projectId)))
      .limit(1);
    if (integration?.mode !== 'live') return null;
    const tokens = await tx
      .select({
        wabaId: integrationTokens.accountRef,
        encValue: integrationTokens.encValue,
        keyId: integrationTokens.keyId,
      })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, integrationId));
    const numbers = await tx
      .select({
        id: waNumbers.id,
        wabaId: waNumbers.wabaId,
        phoneNumberId: waNumbers.phoneNumberId,
      })
      .from(waNumbers)
      .where(eq(waNumbers.projectId, projectId));
    return { tokens, numbers };
  });
  if (!work || work.tokens.length === 0 || !meta || !ring) {
    return whatsappHealth(ref);
  }
  const gc = { appId: meta.appId, appSecret: meta.appSecret, graphVersion: meta.graphVersion };

  for (const t of work.tokens) {
    const mine = work.numbers.filter((n) => n.wabaId === t.wabaId);
    if (mine.length === 0) continue;
    const ids = mine.map((n) => n.id);
    let token: string;
    try {
      token = openToken(
        ring,
        { encValue: t.encValue, keyId: t.keyId },
        `integration_tokens:${projectId}:${integrationId}:${t.wabaId}`,
      );
    } catch {
      // One bad ciphertext must not skip the other WABAs. The value itself is not logged.
      log.warn('wa health token could not be opened', { wabaId: t.wabaId });
      await applyHealthTransitions(
        projectId,
        ids,
        { kind: 'set', health: 'broken', reason: 'token_rejected' },
        deps.enqueue,
      );
      continue;
    }

    // 1. Is the token still valid, and does it still reach this WABA?
    let target: HealthTarget = { kind: 'none' };
    let confirmed = false;
    try {
      const info = await debugToken(gc, token);
      if (!info.isValid) target = { kind: 'set', health: 'broken', reason: 'token_rejected' };
      else if (!info.wabaIds.includes(t.wabaId) || !info.messagingWabaIds.includes(t.wabaId)) {
        target = { kind: 'set', health: 'broken', reason: 'permission_removed' };
      } else confirmed = true;
    } catch (err) {
      target = refusal(err, t.wabaId);
    }
    if (target.kind === 'set') {
      await applyHealthTransitions(projectId, ids, target, deps.enqueue);
      continue; // the whole account is out: no point probing its numbers
    }

    // 2. Is each number still on the Business app?
    for (const n of mine) {
      let numberTarget: HealthTarget = { kind: 'none' };
      try {
        const state = await getPhoneNumber(gc, token, n.phoneNumberId);
        // Only an explicit `false` means the number left the Business app; a missing field is unknown.
        if (state.isOnBizApp === false)
          numberTarget = { kind: 'set', health: 'needs_attention', reason: 'disconnected' };
        // The token, both permissions on this WABA and the number were all just confirmed: an earlier refusal is over.
        else if (confirmed && state.isOnBizApp)
          numberTarget = { kind: 'recover', only: ['permission_removed'] };
      } catch (err) {
        numberTarget = refusal(err, t.wabaId);
      }
      if (numberTarget.kind !== 'none') {
        await applyHealthTransitions(projectId, [n.id], numberTarget, deps.enqueue);
      }
    }
  }
  return whatsappHealth(ref);
}

/** A failed probe call: a withdrawal marks the account; Meta's own trouble changes nothing (logged by code). */
function refusal(err: unknown, wabaId: string): HealthTarget {
  if (!(err instanceof GraphError)) throw err;
  log.warn('wa health probe failed', {
    wabaId,
    kind: err.kind,
    graphCode: err.code,
    graphSubcode: err.subcode,
    fbtraceId: err.fbtraceId,
  });
  return err.kind === 'rejected' ? mapProbeRefusal(err.code, err.subcode) : { kind: 'none' };
}
