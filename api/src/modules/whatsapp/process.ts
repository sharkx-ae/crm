import type { RecordMessageInput } from '../../contracts/functions.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import type { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { onLiveMessage } from '../automation/index.ts';
import type { ObjectContext, ObjectResult } from '../webhooks/dispatch.ts';
import { applyHealthTransitions, mapAccountEvent } from './health.ts';
import { processHistoryChange } from './history.ts';
import { queueMediaFetch } from './media.ts';
import { applyStatusTx, parseStatuses } from './status.ts';
import {
  type Counts,
  type NormalizedMessage,
  type ParsedMessages,
  parseAccountUpdate,
  parseEchoesChange,
  parseEnvelope,
  parseHistoryChange,
  parseMessagesChange,
  parseStateSync,
  phoneNumberIdOf,
  type WaChange,
} from './payload.ts';
import { type RecordOutcome, recordMessageTx } from './record-message.ts';
import { type RoutedNumber, routeByPhoneNumberId, routeByWaba } from './route-number.ts';
import { applyStateSync } from './state-sync.ts';

// F3b (plan §5.2): the `whatsapp_business_account` handler of `webhook.process`. One stored row → its changes → one
// transaction per unit (a message), each idempotent on the WhatsApp message id, so a retry re-runs the whole row and
// finished units count as duplicates. Routing is per change (one POST can carry several numbers): messages, echoes,
// history and state sync by `metadata.phone_number_id`. Nothing is created for an unknown number.
//
// Nothing here logs or returns a phone number, a name or a message body: only reason codes and integer counts.

export type ProcessHooks = ObjectContext & {
  /** Test seam: replaces the recorder, to prove a failing unit leaves the earlier ones committed. */
  record?: typeof recordMessageTx;
  /** Test seam: where the connection-issue emails are queued. */
  enqueue?: typeof defaultEnqueue;
};

const safeName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z_]/g, '')
    .slice(0, 40) || 'field';

const isForeignKeyViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23503' || e?.cause?.code === '23503';
};

export async function processWhatsappPayload(
  payload: unknown,
  hooks: ProcessHooks,
): Promise<ObjectResult> {
  const record = hooks.record ?? recordMessageTx;
  const env = parseEnvelope(payload);
  if (!env.ok) return { projectIds: [], errors: ['bad_envelope'], counts: {} };

  const projectIds = new Set<string>();
  const errors = new Set<string>();
  const counts: Counts = {};
  const bump = (key: string, n = 1): void => {
    if (n > 0) counts[key] = (counts[key] ?? 0) + n;
  };
  const merge = (into: string, from: Counts): void => {
    for (const [k, v] of Object.entries(from)) bump(`${into}_${k}`, v);
  };
  let skipped = env.skippedEntries;
  const cache = new Map<string, RoutedNumber | null>();

  async function route(change: WaChange): Promise<RoutedNumber | null> {
    const id = phoneNumberIdOf(change.value);
    if (!id) return null;
    if (!cache.has(id)) cache.set(id, (await routeByPhoneNumberId(id))[0] ?? null);
    return cache.get(id) ?? null;
  }

  /** One message = one transaction. The lease is extended after each, and the new-lead bell goes out after the commit. */
  async function unit(
    number: RoutedNumber,
    m: NormalizedMessage,
    origin: RecordMessageInput['origin'],
  ): Promise<void> {
    // Why a chat shows "Unsupported message": the counts say which Meta kinds land there (names only, no content).
    if (m.otherKind) bump(`other_${safeName(m.otherKind)}`);
    let out: RecordOutcome;
    try {
      out = await withSystem(number.projectId, (tx) =>
        record(
          tx,
          {
            projectId: number.projectId,
            numberId: number.numberId,
            waMessageId: m.waMessageId,
            direction: m.direction,
            customerPhone: m.customerPhone,
            ts: m.ts,
            type: m.type,
            text: m.text ?? undefined,
            origin,
            ...(m.media ? { media: m.media } : {}),
          },
          { contactName: m.contactName },
        ),
      );
    } catch (err) {
      // The number or client vanished between routing and writing, or the item is not a valid message: skip it. Anything
      // else (the database) aborts the row so the queue retries it.
      if (err instanceof AppError && (err.code === 'NOT_FOUND' || err.code === 'VALIDATION')) {
        skipped++;
        return;
      }
      // R7: the number was deleted while this message was being written (the foreign key to wa_numbers refuses it).
      // Nothing of it is kept, and a retry would only find the number gone.
      if (isForeignKeyViolation(err)) {
        skipped++;
        return;
      }
      throw err;
    }
    projectIds.add(number.projectId);
    // R7: a photo row was stored with this message; its download is queued now that the transaction has committed.
    if (out.mediaMessageId)
      await queueMediaFetch(number.projectId, out.mediaMessageId, hooks.enqueue);
    if (out.collision) bump('collision');
    else if (out.inserted) bump('messages_new');
    else bump('messages_duplicate');
    // A failed notification never undoes a stored message: it is reported (codes only) and the row goes on.
    await out.afterCommit().catch((err: unknown) =>
      reportError({
        source: 'job',
        fingerprint: 'webhook.process:notify',
        message: err instanceof Error ? `${err.name}: ${err.message}` : 'notify failed',
        context: { projectId: number.projectId },
      }),
    );
    if (out.inserted && origin !== 'history' && out.result.leadId) {
      await onLiveMessage({
        projectId: number.projectId,
        leadId: out.result.leadId,
        direction: m.direction,
        origin,
        ts: new Date(m.ts),
      }).catch((err: unknown) =>
        reportError({
          source: 'job',
          fingerprint: 'webhook.process:automation',
          message: err instanceof Error ? err.name : 'automation failed',
          context: { projectId: number.projectId },
        }),
      );
    }
    await hooks.heartbeat();
  }

  async function messages(
    number: RoutedNumber,
    parsed: ParsedMessages,
    name: string,
    origin: RecordMessageInput['origin'],
  ): Promise<void> {
    merge(name, parsed.ignored);
    skipped += Object.values(parsed.skipped).reduce((a, b) => a + b, 0);
    for (const m of parsed.messages) await unit(number, m, origin);
  }

  for (const change of env.changes) {
    const ctx = { receivedAt: hooks.receivedAt };
    switch (change.field) {
      case 'messages':
      case 'smb_message_echoes':
      case 'history':
      case 'smb_app_state_sync': {
        const number = await route(change);
        if (!number) {
          errors.add('unknown_number');
          bump('unknown_number');
          break;
        }
        // R4: a number disconnected in the CRM keeps its chats, and a later delivery is closed unrouted.
        // Only this reason. A sibling number in the same payload is still recorded.
        if (number.healthReason === 'disconnected_by_user') {
          errors.add('unrouted');
          break;
        }
        if (change.field === 'messages') {
          // R8: delivery receipts of messages staff sent from the CRM (forward only, other rows untouched).
          for (const st of parseStatuses(change.value)) {
            const changed = await withSystem(number.projectId, (tx) =>
              applyStatusTx(tx, number.projectId, st),
            );
            if (changed) {
              projectIds.add(number.projectId);
              bump('statuses_applied');
            }
          }
          await messages(number, parseMessagesChange(change.value, ctx), 'messages', 'customer');
        } else if (change.field === 'smb_message_echoes') {
          await messages(number, parseEchoesChange(change.value, ctx), 'echoes', 'app');
        } else if (change.field === 'history') {
          const parsed = parseHistoryChange(change.value, ctx);
          merge('history', parsed.ignored);
          skipped += Object.values(parsed.skipped).reduce((a, b) => a + b, 0);
          const out = await processHistoryChange(number, parsed, {
            record,
            heartbeat: hooks.heartbeat,
          });
          if (out.projectId) projectIds.add(out.projectId);
          for (const e of out.errors) errors.add(e);
          for (const [k, v] of Object.entries(out.counts)) bump(k, v);
          skipped += out.skipped;
        } else {
          const parsed = parseStateSync(change.value);
          merge('state_sync', parsed.ignored);
          skipped += Object.values(parsed.skipped).reduce((a, b) => a + b, 0);
          const out = await applyStateSync(number, parsed, hooks.heartbeat);
          if (out.projectId) projectIds.add(out.projectId);
          for (const [k, v] of Object.entries(out.counts)) bump(k, v);
        }
        break;
      }
      case 'account_update': {
        const parsed = parseAccountUpdate(change.wabaId, change.value);
        if (!parsed) {
          bump('ignored_account_update');
          break;
        }
        const target = mapAccountEvent(parsed);
        if (target.kind === 'none') {
          bump(`ignored_account_update_${safeName(parsed.event)}`);
          break;
        }
        // The account is waba_info.waba_id when the event has one, else the entry id (ledger A9).
        let numbers: RoutedNumber[] = [];
        for (const candidate of parsed.wabaCandidates) {
          numbers = await routeByWaba(candidate);
          if (numbers.length > 0) break;
        }
        if (numbers.length === 0) {
          errors.add('unknown_waba');
          bump('unknown_waba');
          break;
        }
        const clients = [...new Set(numbers.map((n) => n.projectId))];
        const only = clients[0];
        if (clients.length > 1 || !only) {
          // One account spread over several clients: writing to any of them could be wrong. Nothing is written.
          errors.add('ambiguous_waba');
          bump('ambiguous_waba');
          await reportError({
            source: 'job',
            fingerprint: 'wa.health:ambiguous_waba',
            message: 'a WhatsApp account event matched numbers of more than one client',
            context: { clients: clients.length },
          });
          break;
        }
        const res = await applyHealthTransitions(
          only,
          numbers.map((n) => n.numberId),
          target,
          hooks.enqueue,
        );
        projectIds.add(only);
        bump('health_changed', res.changed);
        await hooks.heartbeat();
        break;
      }
      default:
        bump(`ignored_${safeName(change.field)}`);
    }
  }

  if (skipped > 0) errors.add(`skipped_items:${skipped}`);
  if ((counts.collision ?? 0) > 0) errors.add(`collision:${counts.collision}`);
  return { projectIds: [...projectIds], errors: [...errors], counts };
}
