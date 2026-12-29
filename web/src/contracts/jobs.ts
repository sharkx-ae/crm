// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso, locale } from './common.ts';

// Later templates (task_due, connection_issue, no_reply…) are added by their owners as new enum values.
export const emailTemplate = z.enum([
  'invite',
  'code',
  'reset',
  'alert',
  'connection_issue',
  'task_due',
  'no_reply',
  'project_access',
  'ticket_new',
  'ticket_resolved',
]);

// CONTRACTS §5: pg-boss job name → payload.
export const jobs = {
  'webhook.process': z.object({ webhookEventId: z.uuid() }),
  // Same work for a stored WhatsApp `history` delivery, on its own queue: an import never delays live messages or leads.
  'wa.history.process': z.object({ webhookEventId: z.uuid() }),
  // `cursor` is reserved and unused: Meta pushes history as webhooks, there is no cursor to resume from (F3b Q8).
  'wa.history.sync': z.object({ numberId: z.uuid(), cursor: z.string().optional() }),
  // R7: downloads one WhatsApp photo. `projectId` opens the rows under RLS (as conversion.send).
  'wa.media.fetch': z.object({ messageId: z.uuid(), projectId: z.uuid() }),
  // R8: sends one queued staff reply (a `pending` crm message row) through Graph.
  'wa.message.send': z.object({ messageId: z.uuid(), projectId: z.uuid() }),
  // Cron every 5 minutes (worker): re-queues stuck webhook rows and runs the history-sync watchdog (F3b D2).
  'meta.sweep': z.object({}),
  // `projectId` lets the worker open the row under RLS (a row is visible only inside withSystem(projectId)).
  'conversion.send': z.object({ conversionEventId: z.uuid(), projectId: z.uuid() }),
  // Cron every minute (worker): re-queues pending/retrying conversion rows whose job was lost (F11a).
  'conversion.sweep': z.object({}),
  'integration.health': z.object({}),
  // F9a: one poll of one connected integration (TikTok now, LinkedIn in F9b). `projectId` opens the row under RLS.
  'lead.poll': z.object({ integrationId: z.uuid(), projectId: z.uuid() }),
  // Cron every 15 minutes (worker): enqueues one `lead.poll` per connected integration whose adapter can poll (F9a D2).
  'lead.poll.sweep': z.object({}),
  // `ruleId` is set by a Tier 2 rule timer. The built-in no-reply alert sends none.
  // `since` is the inbound timestamp the alert is waiting on.
  'automation.timer': z.object({
    projectId: z.uuid(),
    leadId: z.uuid(),
    since: iso,
    kind: z.enum(['no_reply', 'unreviewed']),
    ruleId: z.uuid().optional(),
  }),
  'task.reminder': z.object({ taskId: z.uuid(), projectId: z.uuid() }),
  'email.send': z.object({
    to: z.email(),
    template: emailTemplate,
    locale,
    data: z.record(z.string(), z.unknown()),
  }),
  'csv.import': z.object({
    projectId: z.uuid(),
    uploadId: z.uuid(),
    mapping: z.record(z.string(), z.string()),
  }),
  // Cron every minute (worker): sends the not-yet-pushed bell rows of the last ten minutes to the people's phones (M4).
  'push.dispatch': z.object({}),
  maintenance: z.object({}),
};

export type EmailTemplate = z.infer<typeof emailTemplate>;
export type JobName = keyof typeof jobs;
export type JobPayload<N extends JobName> = z.infer<(typeof jobs)[N]>;
