import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { healthResponse } from '../src/contracts/index.ts';
import { getPool } from '../src/db/index.ts';
import { testEnv } from './helpers/env.ts';

const env = testEnv();

describe('GET /health', () => {
  afterAll(async () => {
    await getPool().end();
  });

  it('reports db and queue in O(1) with cache-control: no-store', async () => {
    const app = await buildApp(env);
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = healthResponse.parse(res.json());
    expect(body).toMatchObject({
      status: 'ok',
      service: 'api',
      checks: { db: 'ok', queue: 'ok', integrations: {} },
      lastWebhookAt: null,
    });
    expect(body.version).toBeTruthy();
    // F15e-10 / R1-10: public health must not expose commit or appEnv
    const raw = res.json() as Record<string, unknown>;
    expect(raw.commit).toBeUndefined();
    expect(raw.appEnv).toBeUndefined();
    await app.close();
  });
});
