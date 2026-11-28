import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getPool } from '../../db/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projects } from '../projects/schema.ts';
import { routeById, routeByPhoneNumberId, routeByWaba, routeUnsynced } from './route-number.ts';
import { waNumbers } from './schema.ts';

afterAll(() => getPool().end());

const digits = (n: number) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

async function client(wabaId: string, count: number) {
  const projectId = randomUUID();
  const phoneNumberIds = Array.from({ length: count }, () => `pn-${randomUUID()}`);
  await withSystem(projectId, async (tx) => {
    await tx.insert(projects).values({ id: projectId, name: `Route ${projectId}` });
    await tx.insert(waNumbers).values(
      phoneNumberIds.map((phoneNumberId) => ({
        projectId,
        phoneE164: `+9714${digits(8)}`,
        phoneNumberId,
        wabaId,
      })),
    );
  });
  return { projectId, phoneNumberIds };
}

describe('route-number', () => {
  it('finds the one number a phone_number_id names, with its client and state, and nothing else', async () => {
    const waba = `waba-${randomUUID()}`;
    const a = await client(waba, 1);
    await client(`waba-${randomUUID()}`, 1);
    const [pnid] = a.phoneNumberIds;
    const routed = await routeByPhoneNumberId(pnid ?? '');
    expect(routed).toHaveLength(1);
    expect(routed[0]).toMatchObject({
      projectId: a.projectId,
      wabaId: waba,
      phoneNumberId: pnid,
      health: 'connected',
      healthReason: null,
      syncState: 'none',
    });
    expect(Object.keys(routed[0] ?? {}).sort()).toEqual(
      [
        'health',
        'healthReason',
        'numberId',
        'onboardedAt',
        'phoneNumberId',
        'projectId',
        'syncState',
        'wabaId',
      ].sort(),
    ); // no phone number, no token
  });

  it('an unknown phone_number_id routes nowhere', async () => {
    expect(await routeByPhoneNumberId(`pn-${randomUUID()}`)).toEqual([]);
  });

  it('lists every number of a WABA, and none of another', async () => {
    const waba = `waba-${randomUUID()}`;
    const a = await client(waba, 2);
    await client(`waba-${randomUUID()}`, 1);
    const routed = await routeByWaba(waba);
    expect(routed.map((r) => r.phoneNumberId).sort()).toEqual([...a.phoneNumberIds].sort());
    expect(new Set(routed.map((r) => r.projectId))).toEqual(new Set([a.projectId]));
    expect(await routeByWaba(`waba-${randomUUID()}`)).toEqual([]);
  });

  it('finds one number by its own id, and none for an unknown id', async () => {
    const a = await client(`waba-${randomUUID()}`, 1);
    const [pnid] = a.phoneNumberIds;
    const byPnid = (await routeByPhoneNumberId(pnid ?? ''))[0];
    const byId = await routeById(byPnid?.numberId ?? '');
    expect(byId).toEqual(byPnid);
    expect(await routeById(randomUUID())).toBeNull();
  });

  it('lists the numbers whose history sync is not finished, and not the finished ones', async () => {
    const a = await client(`waba-${randomUUID()}`, 2);
    const [p1, p2] = a.phoneNumberIds;
    const first = (await routeByPhoneNumberId(p1 ?? ''))[0];
    const second = (await routeByPhoneNumberId(p2 ?? ''))[0];
    await withSystem(a.projectId, (tx) =>
      tx
        .update(waNumbers)
        .set({ syncState: 'done' })
        .where(eq(waNumbers.id, second?.numberId ?? '')),
    );
    const ids = (await routeUnsynced()).map((r) => r.numberId);
    expect(ids).toContain(first?.numberId);
    expect(ids).not.toContain(second?.numberId);
  });
});
