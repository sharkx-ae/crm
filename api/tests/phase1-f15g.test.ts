import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { closePool, getPool } from '../src/db/index.ts';
import { MIGRATION_LOCK_KEY, runMigrations } from '../src/db/migrator.ts';
import { dbSchema, parseEnv } from '../src/lib/env.ts';
import { serverOptions } from '../src/lib/http/plugin.ts';
import { wrapWorkerLogger } from '../src/worker/registry.ts';
import { testEnv } from './helpers/env.ts';

const env = testEnv();

describe('F15g Phase 1 — availability, pool safety & observability', () => {
  it('enforces 256 KiB default bodyLimit while allowing CSV 5 MiB override', async () => {
    const opts = serverOptions(env);
    expect(opts.bodyLimit).toBe(256 * 1024);

    const app = await buildApp(env);
    try {
      const oversize = JSON.stringify({ email: 'a@b.com', password: 'x'.repeat(300 * 1024) });
      const res = await app.inject({
        method: 'POST',
        url: '/auth/login',
        headers: {
          'x-internal-token': env.INTERNAL_API_TOKEN,
          'content-type': 'application/json',
        },
        payload: oversize,
      });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: { code: 'VALIDATION' } });

      // CSV route allows >256 KiB payloads (up to 5 MiB) and does not hit 413 on a 300 KiB body.
      const csvBody = JSON.stringify({
        filename: 'leads.csv',
        csv: `email\n${'a@b.com\n'.repeat(35_000)}`,
      });
      const csvRes = await app.inject({
        method: 'POST',
        url: '/projects/00000000-0000-0000-0000-000000000000/csv-imports',
        headers: {
          'x-internal-token': env.INTERNAL_API_TOKEN,
          'content-type': 'application/json',
        },
        payload: csvBody,
      });
      // Unauthenticated -> 401 (proving bodyLimit did not reject it with 413/422)
      expect(csvRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('attaches pool error listener and supports closePool() cleanly', async () => {
    const pool = getPool();
    expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);
    // Emitting an error on the pool must not throw uncaught.
    expect(() => pool.emit('error', new Error('simulated idle disconnect'))).not.toThrow();
    await closePool();
    // Re-acquiring creates a fresh pool with an error listener.
    const fresh = getPool();
    expect(fresh).not.toBe(pool);
    expect(fresh.listenerCount('error')).toBeGreaterThanOrEqual(1);
    await closePool();
  });

  it('parses DB_POOL_MAX and BOSS_POOL_MAX with safe defaults', () => {
    const defaults = parseEnv(dbSchema, { DATABASE_URL: env.DATABASE_URL }, 'db');
    expect(defaults.DB_POOL_MAX).toBe(10);
    expect(defaults.BOSS_POOL_MAX).toBe(5);

    const custom = parseEnv(
      dbSchema,
      { DATABASE_URL: env.DATABASE_URL, DB_POOL_MAX: '20', BOSS_POOL_MAX: '3' },
      'db',
    );
    expect(custom.DB_POOL_MAX).toBe(20);
    expect(custom.BOSS_POOL_MAX).toBe(3);
  });

  it('forwards warn, error, and debug to the underlying worker logger', () => {
    const info = vi.fn();
    const warn = vi.fn();
    const error = vi.fn();
    const debug = vi.fn();
    const wrapped = wrapWorkerLogger({ info, warn, error, debug });

    wrapped.info('i', { a: 1 });
    wrapped.warn('w', { b: 2 });
    wrapped.error('e', { c: 3 });
    wrapped.debug('d', { d: 4 });

    expect(info).toHaveBeenCalledWith('i', { a: 1 });
    expect(warn).toHaveBeenCalledWith('w', { b: 2 });
    expect(error).toHaveBeenCalledWith('e', { c: 3 });
    expect(debug).toHaveBeenCalledWith('d', { d: 4 });
  });

  it('configures Pino redact paths for sensitive headers and PII fields', () => {
    const opts = serverOptions(env);
    const logger = opts.logger as { redact?: { paths: string[]; censor: string } };
    expect(logger.redact?.censor).toBe('[REDACTED]');
    expect(logger.redact?.paths).toContain('req.headers.authorization');
    expect(logger.redact?.paths).toContain('req.headers.cookie');
    expect(logger.redact?.paths).toContain('req.headers["x-internal-token"]');
    expect(logger.redact?.paths).toContain('*.password');
    expect(logger.redact?.paths).toContain('*.token');
  });

  it('respects advisory lock and lock_timeout in runMigrations', async () => {
    const client = await getPool().connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      await expect(runMigrations(env.DATABASE_URL, { lockTimeoutMs: 150 })).rejects.toThrow(
        /lock timeout/i,
      );
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
      client.release();
      await closePool();
    }
  });
});
