import { createLogger } from '../../lib/log/index.ts';
import { runPoll, sweepPolls } from '../../modules/integrations/hub/poll.ts';
import type { JobHandler } from '../run-job.ts';
import { configOfWorker } from './webhook-process.ts';

// F9a: `lead.poll.sweep` (cron every 15 minutes) queues one `lead.poll` per connected polling integration; `lead.poll`
// polls one. Integer counts only in the log: never a lead, a name, a phone number or a token.
const log = createLogger('info', { service: 'worker' });

export const leadPollSweep: JobHandler<'lead.poll.sweep'> = async () => {
  const out = await sweepPolls();
  if (out.enqueued > 0 || out.failed > 0) log.info('lead poll sweep', out);
};

export const leadPoll: JobHandler<'lead.poll'> = async (data) => {
  const out = await runPoll(data, configOfWorker(), { warn: (o, m) => log.warn(m, o) });
  log.info('lead poll', { ingested: out.ingested, note: out.note });
};

export const leadPollTag = (): string => 'poll';
export const leadPollSweepTag = (): string => 'sweep';
