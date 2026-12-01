import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { pipelineStages } from '../../src/modules/pipeline/schema.ts';
import { projects } from '../../src/modules/projects/schema.ts';
import { externalIdOf } from '../../src/modules/webhooks/index.ts';
import { webhookEvents } from '../../src/modules/webhooks/schema.ts';
import { waNumbers } from '../../src/modules/whatsapp/schema.ts';
import { type FixtureTargets, sign, waFixture } from './whatsapp.ts';

// Shared setup for the F3b webhook tests: a fresh client with two WhatsApp numbers on two WABAs, fixtures retargeted to
// its ids (no unique key is ever shared between tests), and signed delivery through the real F3a route.

export type WaClient = {
  projectId: string;
  t: Required<FixtureTargets>;
  numberId: string;
  number2Id: string;
};

const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

export async function newWaClient(): Promise<WaClient> {
  const projectId = randomUUID();
  const t = {
    nonce: randomUUID().slice(0, 8),
    waba1: `1${digits(14)}`,
    waba2: `1${digits(14)}`,
    phoneNumberId1: `2${digits(14)}`,
    phoneNumberId2: `2${digits(14)}`,
  };
  const ids = await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Wa ${projectId}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values([{ projectId, name: 'New', position: 1 }]);
    return tx
      .insert(waNumbers)
      .values([
        {
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: t.phoneNumberId1,
          wabaId: t.waba1,
        },
        {
          projectId,
          phoneE164: `+9714${digits(8)}`,
          phoneNumberId: t.phoneNumberId2,
          wabaId: t.waba2,
        },
      ])
      .returning({ id: waNumbers.id });
  });
  return { projectId, t, numberId: ids[0]?.id ?? '', number2Id: ids[1]?.id ?? '' };
}

/** A body with an extra key, so the same content can be delivered again as a different (not duplicate) row. */
export const uniqueBody = (buf: Buffer): Buffer => {
  const json = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
  return Buffer.from(JSON.stringify({ ...json, _n: randomUUID() }));
};

/** Signs and posts a body to the real route; returns the stored row's id. */
export async function deliverBody(app: FastifyInstance, body: Buffer): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/webhooks/meta',
    payload: body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) },
  });
  expect(res.statusCode).toBe(200);
  const [row] = await withSystem(null, (tx) =>
    tx
      .select({ id: webhookEvents.id })
      .from(webhookEvents)
      .where(eq(webhookEvents.externalId, externalIdOf(body))),
  );
  if (!row) throw new Error('the delivery stored no row');
  return row.id;
}

export const deliverFixture = (app: FastifyInstance, name: string, c: WaClient): Promise<string> =>
  deliverBody(app, uniqueBody(waFixture(name, c.t)));
