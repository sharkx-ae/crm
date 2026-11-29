import { eq } from 'drizzle-orm';
import { getCryptoEnv, getGoogleEnv, getMetaEnv } from '../../lib/env.ts';
import { createLogger } from '../../lib/log/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import type { ConnectConfig } from '../../modules/integrations/connect/config.ts';
import { processGoogleLead } from '../../modules/integrations/google/service.ts';
import { isLeadgenPayload, processLeadgen } from '../../modules/integrations/meta/service.ts';
import { webhookEvents } from '../../modules/webhooks/schema.ts';
import type { JobHandler } from '../run-job.ts';

// `webhook.process` (CONTRACTS §5): one dispatcher, one module per kind of delivery (F5/F6 plan §3.2).
//   meta   + object 'page'                       → Lead Ads (F5, here)
//   meta   + object 'whatsapp_business_account'  → WhatsApp (F3b fills its entry; until then the row stays unprocessed)
//   google                                       → lead forms (F6, here)
// `processed_at` is set only after every item succeeded. A permanent miss (a lead already deleted, a form nobody
// connected) is counted and recorded in `error`, never retried forever; transient trouble throws so the queue retries.
const log = createLogger('info', { service: 'worker' });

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

export const makeWebhookProcess =
  (handlers: Handlers = realHandlers()): JobHandler<'webhook.process'> =>
  async ({ webhookEventId }) => {
    const event = await withSystem(null, async (tx) => {
      const [row] = await tx
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.id, webhookEventId));
      return row;
    });
    if (!event || event.processedAt) return; // pruned, or already done (a retried or duplicated job)

    let note: string | null;
    if (event.provider === 'google') note = (await handlers.google(event)).note;
    else if (event.provider === 'meta' && isLeadgenPayload(event.payload)) {
      note = (await handlers.leadgen(event.payload)).note;
    } else return; // WhatsApp (F3b) or an unknown delivery: left unprocessed for its owner

    await withSystem(null, (tx) =>
      tx
        .update(webhookEvents)
        .set({ processedAt: new Date(), error: note })
        .where(eq(webhookEvents.id, webhookEventId)),
    );
  };

export const webhookProcess = makeWebhookProcess();
export const webhookTag = (): string => 'webhook';
