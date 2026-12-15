import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Source } from '../../contracts/common.ts';
import { ensureSuperAdmin } from '../../../tests/helpers/db.ts';
import { getPool } from '../../db/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { board } from '../pipeline/service.ts';
import { projects } from '../projects/schema.ts';
import { reportWindow } from '../reports/window.ts';
import { leadEffectiveSource } from './effective-source.ts';
import { leadFilterSql } from './filters.ts';
import { ingestLead } from './ingest.ts';
import { leads } from './schema.ts';

// The effective source: a website lead takes the ad platform its tracking values name; every other lead keeps its source.

afterAll(() => getPool().end());

async function newProject(): Promise<string> {
  const id = randomUUID();
  await withSystem(id, async (tx) => {
    await tx.insert(projects).values({ id, name: `Effective ${id}`, city: 'Dubai' });
    await tx.insert(pipelineStages).values({ projectId: id, name: 'New', position: 1 });
  });
  return id;
}

let n = 0;
const lead = (
  projectId: string,
  source: Source,
  attribution: Record<string, string> = {},
): Promise<unknown> =>
  ingestLead({
    projectId,
    source,
    phone: `+97150${String(1000000 + ++n)}`,
    answers: {},
    attribution,
    receivedAt: new Date().toISOString(),
  });

const sourcesOf = (projectId: string) =>
  withSystem(projectId, async (tx) =>
    tx
      .select({ source: leadEffectiveSource(), stored: leads.source })
      .from(leads)
      .where(eq(leads.projectId, projectId)),
  );

describe('effective source', () => {
  it('maps a website lead to its ad platform and leaves everything else alone', async () => {
    const p = await newProject();
    await lead(p, 'website', { gclid: 'abc' }); // google
    await lead(p, 'website', { fbclid: 'xyz' }); // meta
    await lead(p, 'website', { utm_source: 'Snapchat' }); // snapchat
    await lead(p, 'website', { utm_source: 'linkedin', utm_medium: 'cpc' }); // linkedin
    await lead(p, 'website', { utm_source: 'google', utm_medium: 'cpc' }); // google
    await lead(p, 'website', { utm_source: 'google', utm_medium: 'organic' }); // website
    await lead(p, 'website', { utm_source: 'Instagram' }); // meta
    await lead(p, 'website', { utm_source: 'Mailchimp' }); // website
    await lead(p, 'website', {}); // website
    await lead(p, 'snapchat', { gclid: 'ignored' }); // a connector lead keeps its own source
    const rows = await sourcesOf(p);
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.source] = (counts[r.source] ?? 0) + 1;
    expect(counts).toEqual({ google: 2, meta: 2, snapchat: 2, linkedin: 1, website: 3 });
    // The stored source is untouched: conversion feedback still sees a website lead as a website lead.
    expect(rows.filter((r) => r.stored === 'website')).toHaveLength(9);
  });

  it('the list filter finds a website lead by its effective source', async () => {
    const p = await newProject();
    await lead(p, 'website', { utm_source: 'snapchat' });
    await lead(p, 'snapchat');
    await lead(p, 'website', { utm_source: 'newsletter' });
    const session = { role: 'manager' } as ResolvedSession;
    const found = (source: Source) =>
      withSystem(p, async (tx) =>
        tx
          .select({ id: leads.id })
          .from(leads)
          .where(and(leadFilterSql(session, { projectId: p, source }))),
      );
    expect(await found('snapchat')).toHaveLength(2);
    expect(await found('website')).toHaveLength(1);
    expect(await found('google')).toHaveLength(0);
  });

  it('the reports window counts and filters by the effective source', async () => {
    const p = await newProject();
    await lead(p, 'website', { gclid: 'abc' });
    await lead(p, 'website', { utm_source: 'tiktok' });
    await lead(p, 'tiktok');
    const bySource = (source?: Source) =>
      withSystem(p, async (tx) => {
        const res = await tx.execute<{ source: string; n: number }>(sql`
          with ${reportWindow(p, new Date(), 30, source ? { source } : {})}
          select source, count(*)::int as n from w group by source order by source`);
        return Object.fromEntries(res.rows.map((r) => [r.source, r.n]));
      });
    expect(await bySource()).toEqual({ google: 1, tiktok: 2 });
    expect(await bySource('tiktok')).toEqual({ tiktok: 2 });
  });

  it('the pipeline board filters by the effective source', async () => {
    const p = await newProject();
    await lead(p, 'website', { utm_source: 'snapchat' });
    await lead(p, 'snapchat');
    await lead(p, 'website', {});
    const staff = {
      userId: await ensureSuperAdmin(),
      role: 'super_admin',
      projectIds: [],
      locale: 'en',
      stage: 'active',
      sessionId: 'test',
      name: 'Test',
      email: 'test@test.local',
    } as ResolvedSession;
    const total = async (source?: Source) => {
      const b = await board(staff, p, source ? { source } : {});
      return b.columns.reduce((n, c) => n + c.total, 0);
    };
    expect(await total()).toBe(3);
    expect(await total('snapchat')).toBe(2);
    expect(await total('website')).toBe(1);
  });
});
