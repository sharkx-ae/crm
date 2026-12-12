// API service entry (`pnpm start:api`). Railway sets PORT; '::' accepts IPv4 and IPv6 (private networking).
import { buildApp } from './app.ts';
import { closePool } from './db/index.ts';
import { getApiEnv } from './lib/env.ts';
import { stopQueue } from './lib/queue/index.ts';

const env = getApiEnv();
const app = await buildApp(env);

let stopping = false;
const shutdown = async (signal: string, code = 0) => {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, 'api stopping');
  const force = setTimeout(() => process.exit(1), 20_000);
  force.unref();
  try {
    await app.close();
    await stopQueue();
    await closePool();
  } catch (err) {
    app.log.error({ errorName: err instanceof Error ? err.name : 'unknown' }, 'api shutdown error');
    process.exit(1);
  }
  clearTimeout(force);
  process.exit(code);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (err: Error) => {
  app.log.error({ errorName: err.name }, 'uncaughtException');
  void shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason: unknown) => {
  app.log.error(
    { errorName: reason instanceof Error ? reason.name : 'unknown' },
    'unhandledRejection',
  );
  void shutdown('unhandledRejection', 1);
});

await app.listen({ port: env.PORT, host: '::' });
