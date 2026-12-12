import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { getDbEnv } from '../lib/env.ts';
import { createLogger } from '../lib/log/index.ts';
import * as schema from './schema/index.ts';

// One lazy pool per process. Application code must NOT query through this directly:
// use withTenant()/withSystem() from lib/tenant, which switch to a restricted role so RLS applies.
let pool: pg.Pool | undefined;
let db: ReturnType<typeof create> | undefined;

const poolLog = createLogger('error', { component: 'db-pool' });
const create = (p: pg.Pool) => drizzle(p, { schema });

export type Db = ReturnType<typeof create>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function getPool(): pg.Pool {
  if (!pool) {
    const env = getDbEnv();
    pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: env.DB_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 30_000,
      idle_in_transaction_session_timeout: 30_000,
    });
    // Idle Postgres disconnects emit 'error' on the pool; without a listener Node crashes the process.
    pool.on('error', (err: Error) => {
      poolLog.error('idle db pool error', { errorName: err.name });
    });
  }
  return pool;
}

export function getDb(): Db {
  db ??= create(getPool());
  return db;
}

export async function closePool(): Promise<void> {
  const p = pool;
  pool = undefined;
  db = undefined;
  if (p) await p.end();
}

export async function pingDb(timeoutMs = 2000): Promise<'ok' | 'error'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      getPool().query('select 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return 'ok';
  } catch {
    return 'error';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
