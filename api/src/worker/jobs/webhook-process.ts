import { eq } from 'drizzle-orm';
import {
  getCryptoEnv,
  getGoogleEnv,
  getLinkedinEnv,
  getMetaEnv,
  getSnapchatEnv,
  getTiktokEnv,
} from '../../lib/env.ts';
import { createLogger } from '../../lib/log/index.ts';
import { enqueue } from '../../lib/queue/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import type { WebhookEvent } from '../../modules/integrations/_shared/adapter.ts';
import type { ConnectConfig } from '../../modules/integrations/connect/config.ts';
import { adapterByProvider } from '../../modules/integrations/hub/registry.ts';
import { isLeadgenPayload } from '../../modules/integrations/meta/service.ts';
import {
  objectHandlers,
  processWebhookRow,
  queueOfPayload,
  type RowOutcome,
  registerObjectHandler,
} from '../../modules/webhooks/index.ts';
import { webhookEvents } from '../../modules/webhooks/schema.ts';
import { processWhatsappPayload } from '../../modules/whatsapp/index.ts';
import type { JobHandler } from '../run-job.ts';

// `webhook.process` (CONTRACTS §5): one dispatcher. A delivery goes to the adapter that registered its provider
// (`adapterByProvider`, F9a); WhatsApp is the one exception and is checked first:
//   meta   + object 'whatsapp_business_account'  → WhatsApp (F3b): `processWebhookRow` owns the lease, the heartbeat and
//                                                  finalising the row, so this dispatcher does not touch `processed_at`
//   any other provider                           → its adapter's `processEvent` (Meta Lead Ads, Google, TikTok...). An adapter
//                                                  answers null for a delivery that is not its own: the row stays unprocessed.
// For adapter deliveries, `processed_at` is set only after every item succeeded. A permanent miss (a lead already deleted,
// a form nobody connected) is counted and recorded in `error`, never retried forever; transient trouble throws so the
// queue retries. The log line carries the row id, a status and integer counts: never a phone number, a name or text.
const log = createLogger('info', { service: 'worker' });

registerObjectHandler('whatsapp_business_account', processWhatsappPayload);

export const configOfWorker = (): ConnectConfig => ({
  meta: getMetaEnv(),
  google: getGoogleEnv(),
  tiktok: getTiktokEnv(),
  linkedin: getLinkedinEnv(),
  snapchat: getSnapchatEnv(),
  ring: getCryptoEnv(),
  stateSecret: '',
  apiUrl: '',
  appUrl: '',
});

/** One provider's processor: the note for the row's `error` column, or null when the delivery is not its own. */
export type EventHandler = (event: WebhookEvent) => Promise<{ note: string | null } | null>;

/** The processors by `webhook_events.provider`. Tests inject their own. */
export type Handlers = Map<string, EventHandler>;

/** The older shape tests inject: one handler for Lead Ads payloads, one for Google. Still accepted. */
export type LegacyHandlers = {
  leadgen: (payload: unknown) => Promise<{ note: string | null }>;
  google: (event: {
    payload: unknown;
    projectId: string | null;
  }) => Promise<{ note: string | null }>;
};

const fromLegacy = (h: LegacyHandlers): Handlers =>
  new Map<string, EventHandler>([
    ['google', (event) => h.google(event)],
    ['meta', async (event) => (isLeadgenPayload(event.payload) ? h.leadgen(event.payload) : null)],
  ]);

const realHandlers = (): Handlers =>
  new Map(
    [...adapterByProvider].flatMap(([provider, adapter]) =>
      adapter.processEvent
        ? [
            [
              provider,
              (event: WebhookEvent) =>
                adapter.processEvent?.(event, configOfWorker(), {
                  warn: (o, m) => log.warn(m, o),
                }) ?? Promise.resolve(null),
            ] as const,
          ]
        : [],
    ),
  );

const isWhatsappPayload = (payload: unknown): boolean =>
  typeof payload === 'object' &&
  payload !== null &&
  (payload as { object?: unknown }).object === 'whatsapp_business_account';

const realWhatsapp = (id: string): Promise<RowOutcome> => processWebhookRow(id, objectHandlers);

export const makeWebhookProcess =
  (
    handlers: Handlers | LegacyHandlers = realHandlers(),
    whatsapp: (id: string) => Promise<RowOutcome> = realWhatsapp,
    /** Set on `webhook.process` only: hands a history row to its own queue instead of processing it here. */
    toHistoryQueue?: (id: string) => Promise<unknown>,
  ): JobHandler<'webhook.process' | 'wa.history.process'> =>
  async ({ webhookEventId }) => {
    const byProvider = handlers instanceof Map ? handlers : fromLegacy(handlers);
    const event = await withSystem(null, async (tx) => {
      const [row] = await tx
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.id, webhookEventId));
      return row;
    });
    if (!event || event.processedAt) return; // pruned, or already done (a retried or duplicated job)

    // A job queued before the history queue existed (or by an older api) must not hold a slot live messages need.
    if (
      toHistoryQueue &&
      event.provider === 'meta' &&
      queueOfPayload(event.payload) === 'wa.history.process'
    ) {
      await toHistoryQueue(webhookEventId);
      return;
    }

    if (event.provider === 'meta' && isWhatsappPayload(event.payload)) {
      const out = await whatsapp(webhookEventId);
      log.info('webhook row', {
        webhookEventId,
        status: out.status,
        error: out.error,
        ...out.counts,
      });
      return;
    }

    const handler = byProvider.get(event.provider);
    const outcome = handler ? await handler(event) : null;
    if (!outcome) return; // an unknown delivery: left unprocessed for its owner
    const note = outcome.note;

    await withSystem(null, (tx) =>
      tx
        .update(webhookEvents)
        .set({ processedAt: new Date(), error: note })
        .where(eq(webhookEvents.id, webhookEventId)),
    );
  };

export const webhookProcess = makeWebhookProcess(undefined, undefined, (webhookEventId) =>
  enqueue('wa.history.process', { webhookEventId }, { singletonKey: `${webhookEventId}:fwd` }),
);
export const historyProcess = makeWebhookProcess();
export const webhookTag = (): string => 'webhook';
