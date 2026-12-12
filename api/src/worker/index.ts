// Worker service entry (`pnpm start:worker`). Runs pg-boss consumers; started by Railway's worker service.
// Runs under Node's native TypeScript support: relative imports with explicit .ts extensions, no path aliases.
import { PgBoss } from 'pg-boss';
import { closePool } from '../db/index.ts';
import { getWorkerEnv } from '../lib/env.ts';
import { createLogger } from '../lib/log/index.ts';
import { setBoss, stopQueue } from '../lib/queue/index.ts';
import { registerQueues } from './registry.ts';

const env = getWorkerEnv();
const log = createLogger(env.LOG_LEVEL, { service: 'worker', appEnv: env.APP_ENV });

// The worker owns supervision (retries, expiry, cleanup) and the cron schedule; the api only produces.
const boss = new PgBoss({ connectionString: env.DATABASE_URL, max: env.BOSS_POOL_MAX });
boss.on('error', (err: Error) => log.error('pg-boss error', { errorName: err.name }));

await boss.start();
setBoss(boss);
await registerQueues(boss, log);
log.info('worker started');

let stopping = false;
const shutdown = async (signal: string, code = 0) => {
  if (stopping) return;
  stopping = true;
  log.info('worker stopping', { signal });
  const force = setTimeout(() => process.exit(1), 25_000);
  force.unref();
  try {
    // Graceful: running jobs finish up to timeout; anything still queued stays in Postgres and resumes at the next boot.
    await boss.stop({ graceful: true, timeout: 20_000 });
    await stopQueue();
    await closePool();
  } catch (err) {
    log.error('worker shutdown error', { errorName: err instanceof Error ? err.name : 'unknown' });
    process.exit(1);
  }
  clearTimeout(force);
  process.exit(code);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (err: Error) => {
  log.error('uncaughtException', { errorName: err.name });
  void shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason: unknown) => {
  log.error('unhandledRejection', {
    errorName: reason instanceof Error ? reason.name : 'unknown',
  });
  void shutdown('unhandledRejection', 1);
});
