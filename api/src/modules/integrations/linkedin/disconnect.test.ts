import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { linkedinPack } from '../../../../tests/fixtures/linkedin/contract.ts';
import { rawClient, seedWorld, type World } from '../../../../tests/helpers/db.ts';
import { connectFully, polledCfg, superSession } from '../../../../tests/helpers/polled-world.ts';
import { getPool } from '../../../db/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { leads } from '../../leads/schema.ts';
import { CURSOR_REF, readCursor, writeCursor } from '../_shared/poll.ts';
import { runPoll } from '../hub/poll.ts';
import { integrations, integrationTokens } from '../hub/schema.ts';
import { disconnect } from '../hub/service.ts';
import { setLinkedinFetch } from './api.ts';
import { linkedinAdapter } from './index.ts';

// R4: LinkedIn documents no revoke call, so disconnect only drops the sealed secret and the poll cursor.
// lead.poll then skips the client. A reconnect does not resume the old cursor.
const LAST = new Date('2026-06-01T00:00:00.000Z');
const OLD_CURSOR = new Date('2020-01-01T00:00:00.000Z');
const ACCESS = 'LIFIXTUREaccess0123456789';
const SECRET = 'linkedin-secret-for-tests';

const raw = rawClient();
let w: World;
const warnings: string[] = [];
const log = {
  warn: (o: Record<string, unknown>, m: string) => void warnings.push(JSON.stringify([o, m])),
};
const project = () => w.a.projectId;
const session = () => superSession(w);
const who = () => ({ adapter: linkedinAdapter, session: session(), projectId: project() });
const urls: string[] = [];

beforeAll(async () => {
  await raw.connect();
  w = await seedWorld();
  await raw.query(
    `delete from integrations where platform = 'linkedin' and project_id in ($1, $2)`,
    [w.a.projectId, w.b.projectId],
  );
  await raw.query(`delete from lead_forms where external_form_id like 'linkedin:%'`);
});
afterAll(async () => {
  setLinkedinFetch(undefined);
  await raw.end();
  await getPool().end();
});

function recordEveryCall() {
  urls.length = 0;
  setLinkedinFetch(async (input) => {
    urls.push(String(input));
    return new Response('{}', { status: 404 });
  });
}

describe('LinkedIn disconnect', () => {
  it('drops the secret and the cursor without calling LinkedIn, and the poll does not ingest', async () => {
    linkedinPack.stub();
    const integrationId = await connectFully(linkedinPack, who(), log);
    await withSystem(project(), async (tx) => {
      await writeCursor(
        tx,
        polledCfg.ring as NonNullable<typeof polledCfg.ring>,
        {
          projectId: project(),
          integrationId,
        },
        OLD_CURSOR,
      );
      await tx
        .update(integrations)
        .set({ note: 'linkedin_access', lastDataAt: LAST, updatedAt: new Date() })
        .where(eq(integrations.id, integrationId));
    });
    const before = await counts();
    recordEveryCall();

    const out = await disconnect(session(), project(), 'linkedin', polledCfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 1 });
    expect(urls).toEqual([]);

    const row = await linkedinRow();
    expect(row?.status).toBe('not_connected');
    expect(row?.accountLabel).toBeNull();
    expect(row?.note).toBeNull();
    expect(row?.lastDataAt?.toISOString()).toBe(LAST.toISOString());
    expect(row?.tokens).toBe(0);
    expect(row?.cursor).toBe(0);
    expect(await counts()).toEqual(before);

    const polled = await runPoll({ projectId: project(), integrationId }, polledCfg, log);
    expect(polled).toEqual({ ingested: 0, note: 'not_connected' });
    expect(urls).toEqual([]);

    const again = await disconnect(session(), project(), 'linkedin', polledCfg, log);
    expect(again).toEqual({ ok: true, pages: 0, forms: 0 });

    const audit = await raw.query<{ meta: string }>(
      `select meta::text as meta from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'linkedin' order by at desc limit 1`,
      [project()],
    );
    const meta = audit.rows[0]?.meta ?? '';
    expect(meta).not.toContain(ACCESS);
    expect(meta).not.toContain(SECRET);
    expect(warnings.join('\n')).not.toContain(ACCESS);

    linkedinPack.stub();
    const reconnected = await connectFully(linkedinPack, who(), log);
    await runPoll({ projectId: project(), integrationId: reconnected }, polledCfg, log);
    const leadCalls = linkedinPack.seen().filter((s) => s.call === 'leads');
    expect(leadCalls.length).toBeGreaterThan(0);
    const from = linkedinPack.windowOf(leadCalls[0] as (typeof leadCalls)[number]).from;
    expect(from.getTime()).toBeGreaterThan(Date.parse('2021-01-01T00:00:00.000Z'));
    const cursor = await withSystem(project(), (tx) =>
      readCursor(tx, polledCfg.ring as NonNullable<typeof polledCfg.ring>, {
        projectId: project(),
        integrationId: reconnected,
      }),
    );
    expect(cursor?.getUTCFullYear()).not.toBe(2020);
  });

  it('a project with nothing connected writes one audit row and calls LinkedIn nothing', async () => {
    recordEveryCall();
    const before = await auditCount(w.b.projectId);
    const out = await disconnect(session(), w.b.projectId, 'linkedin', polledCfg, log);
    expect(out).toEqual({ ok: true, pages: 0, forms: 0 });
    expect(urls).toEqual([]);
    expect(await auditCount(w.b.projectId)).toBe(before + 1);
  });
});

async function counts() {
  const leadRows = await withSystem(project(), (tx) =>
    tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.projectId, project()), eq(leads.source, 'linkedin'))),
  );
  const contact = await raw.query<{ n: number }>(
    `select count(*)::int as n from contacts where project_id = $1`,
    [project()],
  );
  return { leads: leadRows.length, contacts: contact.rows[0]?.n ?? 0 };
}

async function auditCount(projectId: string) {
  const res = await raw.query(
    `select 1 from audit_log where project_id = $1 and action = 'integration.disconnected' and meta->>'platform' = 'linkedin'`,
    [projectId],
  );
  return res.rowCount ?? 0;
}

async function linkedinRow() {
  return withSystem(project(), async (tx) => {
    const [hit] = await tx
      .select()
      .from(integrations)
      .where(and(eq(integrations.projectId, project()), eq(integrations.platform, 'linkedin')));
    if (!hit) return null;
    const tokens = await tx
      .select({ accountRef: integrationTokens.accountRef })
      .from(integrationTokens)
      .where(eq(integrationTokens.integrationId, hit.id));
    return {
      status: hit.status,
      accountLabel: hit.accountLabel,
      note: hit.note,
      lastDataAt: hit.lastDataAt,
      tokens: tokens.length,
      cursor: tokens.filter((t) => t.accountRef === CURSOR_REF).length,
    };
  });
}
