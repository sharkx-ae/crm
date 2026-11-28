import { eq } from 'drizzle-orm';
import { getCryptoEnv, getGoogleEnv, getMetaEnv } from '../../lib/env.ts';
import { createLogger } from '../../lib/log/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import type { ConnectConfig } from '../../modules/integrations/connect/config.ts';
import { processGoogleLead } from '../../modules/integrations/google/service.ts';
import { isLeadgenPayload, processLeadgen } from '../../modules/integrations/meta/service.ts';
import {
  objectHandlers,
  type RowOutcome,
  processWebhookRow,
  registerObjectHandler,
} from '../../modules/webhooks/index.ts';
import { webhookEvents } from '../../modules/webhooks/schema.ts';
import { processWhatsappPayload } from '../../modules/whatsapp/index.ts';
import type { JobHandler } from '../run-job.ts';

// `webhook.process` (CONTRACTS §5): one dispatcher, one module per kind of delivery (F5/F6 plan §3.2).
//   meta   + object 'page'                       → Lead Ads (F5)
//   meta   + object 'whatsapp_business_account'  → WhatsApp (F3b): `processWebhookRow` owns the lease, the heartbeat and
//                                                  finalising the row, so this dispatcher does not touch `processed_at`
//   google                                       → lead forms (F6)
// For Lead Ads and Google, `processed_at` is set only after every item succeeded. A permanent miss (a lead already deleted,
// a form nobody connected) is counted and recorded in `error`, never retried forever; transient trouble throws so the
// queue retries. The log line carries the row id, a status and integer counts: never a phone number, a name or text.
const log = createLogger('info', { service: 'worker' });

registerObjectHandler('whatsapp_business_account', processWhatsappPayload);

const configOfWorker = (): ConnectConfig => ({
  meta: getMetaEnv(),
  google: getGoogleEnv(),
  ring: getCryptoEnv(),
  stateSecret: '',
  apiUrl: '',
  appUrl: '',
});

export type Handlers = {
  leadgen: (payload: unknown) => Promise<{ note: string | null }>;
  google: (event: {
    payload: unknown;
    projectId: string | null;
  }) => Promise<{ note: string | null }>;
};

const realHandlers = (): Handlers => ({
  leadgen: async (payload) => {
    const out = await processLeadgen(payload, configOfWorker(), {
      warn: (o, m) => log.warn(m, o),
    });
    const skipped = Object.entries(out.skipped).map(([k, n]) => `${k}:${n}`);
    return { note: skipped.length > 0 ? skipped.join(',') : null };
  },
  google: async (event) => {
    const out = await processGoogleLead(event);
    return { note: out.ingested ? null : (out.reason ?? 'no_integration') };
  },
});

const isWhatsappPayload = (payload: unknown): boolean =>
  typeof payload === 'object' &&
  payload !== null &&
  (payload as { object?: unknown }).object === 'whatsapp_business_account';

const realWhatsapp = (id: string): Promise<RowOutcome> => processWebhookRow(id, objectHandlers);

export const makeWebhookProcess =
  (
    handlers: Handlers = realHandlers(),
    whatsapp: (id: string) => Promise<RowOutcome> = realWhatsapp,
  ): JobHandler<'webhook.process'> =>
  async ({ webhookEventId }) => {
    const event = await withSystem(null, async (tx) => {
      const [row] = await tx
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.id, webhookEventId));
      return row;
    });
    if (!event || event.processedAt) return; // pruned, or already done (a retried or duplicated job)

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

    let note: string | null;
    if (event.provider === 'google') note = (await handlers.google(event)).note;
    else if (event.provider === 'meta' && isLeadgenPayload(event.payload)) {
      note = (await handlers.leadgen(event.payload)).note;
    } else return; // an unknown delivery: left unprocessed for its owner

    await withSystem(null, (tx) =>
      tx
        .update(webhookEvents)
        .set({ processedAt: new Date(), error: note })
        .where(eq(webhookEvents.id, webhookEventId)),
    );
  };

export const webhookProcess = makeWebhookProcess();
export const webhookTag = (): string => 'webhook';
