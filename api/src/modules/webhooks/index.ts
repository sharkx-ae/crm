// Public API of the webhooks module (F3a). Routes in src/routes/webhooks call these; F3b's `webhook.process` processes
// the stored rows (process.ts, dispatch.ts). Nothing else reaches into signature.ts or service.ts.

export {
  type ObjectContext,
  type ObjectHandler,
  type ObjectResult,
  objectHandlers,
  registerObjectHandler,
} from './dispatch.ts';
export { processWebhookRow, type RowOutcome } from './process.ts';
export { queueOfPayload } from './queue-of.ts';
export { externalIdOf, type StoredWebhook, storeWebhook } from './service.ts';
export { verifyMetaSignature } from './signature.ts';
export { MAX_SWEEPS, type SweepResult, sweepUnprocessed } from './sweep.ts';
