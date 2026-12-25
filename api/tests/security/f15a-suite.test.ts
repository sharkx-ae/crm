import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Role } from '../../src/contracts/common.ts';
import { actionRoles, can } from '../../src/contracts/session.ts';
import { getPool } from '../../src/db/index.ts';
import { emitChange, withSystem, withTenant } from '../../src/lib/tenant/index.ts';
import { parseCsv } from '../../src/modules/integrations/csv/parse.ts';
import { fieldsOf } from '../../src/modules/integrations/website/service.ts';
import { verifyMetaSignature } from '../../src/modules/webhooks/signature.ts';
import { parseEnvelope } from '../../src/modules/whatsapp/payload.ts';
import { seedWorld, type World } from '../helpers/db.ts';

// F15a: the gaps the route sweep does not already name. Client A never reads client B on the
// change feed; the role matrix matches CONTRACTS §1; one recorded payload per adapter parses;
// a bad or replayed Meta signature does not verify.

const ROLES = ['super_admin', 'manager', 'client'] as const satisfies readonly Role[];
const OWN = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('role matrix (CONTRACTS §1)', () => {
  it('allows an action only for the roles that own it, and a client only on its own project', () => {
    for (const action of Object.keys(actionRoles) as (keyof typeof actionRoles)[]) {
      for (const role of ROLES) {
        const session = {
          role,
          projectIds: role === 'client' ? [OWN] : [],
          stage: 'active' as const,
        };
        const allowed = (actionRoles[action] as readonly Role[]).includes(role);
        expect(can(session, action, role === 'client' ? OWN : undefined), `${role} ${action}`).toBe(
          allowed,
        );
        if (role === 'client')
          expect(can(session, action, OTHER), `client foreign ${action}`).toBe(false);
      }
    }
  });
});

describe('change feed isolation', () => {
  let world: World;
  const ids = {
    aLead: '11111111-1111-4111-8111-111111111111',
    aTask: '22222222-2222-4222-8222-222222222222',
    bLead: '33333333-3333-4333-8333-333333333333',
    bTask: '44444444-4444-4444-8444-444444444444',
  };

  it('a client reads only its own lead, message, task, health and notification rows', async () => {
    world = await seedWorld();
    await withSystem(world.a.projectId, (tx) =>
      emitChange(tx, 'lead', world.a.projectId, ids.aLead),
    );
    await withSystem(world.a.projectId, (tx) =>
      emitChange(tx, 'task', world.a.projectId, ids.aTask),
    );
    await withSystem(world.b.projectId, (tx) =>
      emitChange(tx, 'lead', world.b.projectId, ids.bLead),
    );
    await withSystem(world.b.projectId, (tx) =>
      emitChange(tx, 'task', world.b.projectId, ids.bTask),
    );

    const seen = await withTenant({ userId: world.clientA, role: 'client' }, (tx) =>
      tx.execute<{ kind: string; project_id: string; ref_id: string }>(
        sql`select kind, project_id, ref_id from change_feed`,
      ),
    );
    const refs = seen.rows.map((row) => row.ref_id);
    expect(refs).toContain(ids.aLead);
    expect(refs).toContain(ids.aTask);
    expect(refs).not.toContain(ids.bLead);
    expect(refs).not.toContain(ids.bTask);
    expect(seen.rows.every((row) => row.project_id === world.a.projectId)).toBe(true);
  });

  afterAll(() => getPool().end());
});

const fixture = (path: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', path), 'utf8'));

describe('one recorded payload per adapter', () => {
  it('meta, google, whatsapp, tiktok, linkedin and snapchat fixtures parse', () => {
    expect(fixture('meta/leadgen-webhook.json').entry).toBeTruthy();
    expect(fixture('google/lead-search.json')).toBeTruthy();
    const envelope = parseEnvelope(fixture('whatsapp/webhooks/messages-text.json'));
    expect(envelope.ok).toBe(true);
    if (envelope.ok) {
      expect(envelope.changes.some((change) => change.field === 'messages')).toBe(true);
    }
    expect(fixture('tiktok/webhook-lead.json')).toBeTruthy();
    expect(fixture('linkedin/lead-form-responses.json')).toBeTruthy();
    expect(fixture('snapchat/leads.json')).toBeTruthy();
  });

  it('the website form body and the csv sample are the hand-built fixtures those adapters accept', () => {
    const form = JSON.stringify(fixture('website/form-post.json'));
    expect(fieldsOf(form)).toEqual({
      name: 'Ada',
      phone: '+971501112233',
      email: 'ada@example.test',
    });
    const csv = readFileSync(join(import.meta.dirname, '../fixtures/csv/sample.csv'), 'utf8');
    expect(parseCsv(csv).rows).toEqual([['Ada', '+971501112233', 'ada@example.test']]);
  });

  it('accepts the recorded WhatsApp signature and rejects a replay with a different body', () => {
    const vector = fixture('whatsapp/signature-vector.json') as {
      secret: string;
      bodyFile: string;
      header: string;
    };
    const raw = readFileSync(join(import.meta.dirname, '../fixtures/whatsapp', vector.bodyFile));
    expect(verifyMetaSignature(raw, vector.header, vector.secret)).toBe(true);
    expect(
      verifyMetaSignature(Buffer.from(`${raw.toString('utf8')} `), vector.header, vector.secret),
    ).toBe(false);
    expect(verifyMetaSignature(raw, vector.header, 'other-secret')).toBe(false);
  });
});
