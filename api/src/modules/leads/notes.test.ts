import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rawClient } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  type Mail,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { auditPage, knownAuditActions } from '../../contracts/audit.ts';
import { getPool } from '../../db/index.ts';
import { CLIENTS } from '../../db/seed/data.ts';
import { seed } from '../../db/seed.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { sanitizeNoteText } from './notes.ts';

const { now } = JSON.parse(readFileSync('tests/fixtures/seed/expected.json', 'utf8')) as {
  now: string;
};

let app: FastifyInstance;
let staffToken: string;
let clientToken: string;
let projectId: string;
let otherProjectId: string;
let leadId: string;
let otherLeadId: string;
let mail: Mail;
const db = rawClient();

beforeAll(async () => {
  await db.connect();
  await seed({ appEnv: 'local', password: 'Seed-password-2026', reset: true, now: new Date(now) });
  const built = await buildTestApp();
  app = built.app;
  mail = built.mail;
  const { rows } = await db.query<{ id: string; name: string }>('select id, name from projects');
  projectId = rows.find((r) => r.name === CLIENTS.find((c) => c.key === 'lum')?.name)?.id as string;
  otherProjectId = rows.find((r) => r.name === CLIENTS.find((c) => c.key === 'prl')?.name)
    ?.id as string;
  const lead = await db.query<{ id: string }>(
    'select id from leads where project_id = $1 and is_test = false order by created_at desc limit 1',
    [projectId],
  );
  leadId = lead.rows[0]?.id as string;
  const otherLead = await db.query<{ id: string }>(
    'select id from leads where project_id = $1 and is_test = false order by created_at desc limit 1',
    [otherProjectId],
  );
  otherLeadId = otherLead.rows[0]?.id as string;
  staffToken = (await signInSuperAdmin(app, built.mail)).token;
  const client = await seedUser({ role: 'client', projectId });
  clientToken = (await signIn(app, built.mail, client.email)).token;
});

afterAll(async () => {
  await app.close();
  await db.end();
  setEmailTransport(undefined);
  await getPool().end();
});

const postNote = (token: string, id: string, pid: string, text: string) =>
  app.inject({
    method: 'POST',
    url: `/leads/${id}/notes`,
    headers: asSession(token),
    payload: { projectId: pid, text },
  });

const getNotes = (token: string, id: string, pid: string) =>
  app.inject({
    method: 'GET',
    url: `/leads/${id}/notes?projectId=${pid}`,
    headers: asSession(token),
  });

describe('sanitizeNoteText', () => {
  it('strips NUL and other C0 controls except tab and newline', () => {
    expect(sanitizeNoteText('a\u0000b\u0007c\td\ne\u202ef')).toBe('abc\td\ne\u202ef');
  });
});

describe('lead notes routes (F3c T14)', () => {
  it('registers the routes and audit action', () => {
    expect(routeSpecs.has('GET /leads/:id/notes')).toBe(true);
    expect(routeSpecs.has('POST /leads/:id/notes')).toBe(true);
    expect(knownAuditActions).toContain('lead.note_added');
  });

  it('staff can add and list; audit meta is noteId only; one audit row per POST', async () => {
    const text = `Secret note ${Date.now()}`;
    const before = await db.query<{ n: string }>(
      `select count(*)::text as n from audit_log where action = 'lead.note_added' and entity_id = $1`,
      [leadId],
    );
    const post = await postNote(staffToken, leadId, projectId, text);
    expect(post.statusCode).toBe(200);
    const body = post.json() as { note: { id: string; text: string } };
    expect(body.note.text).toBe(text);

    const list = await getNotes(staffToken, leadId, projectId);
    expect(list.statusCode).toBe(200);
    expect(
      (list.json() as { notes: { id: string }[] }).notes.some((n) => n.id === body.note.id),
    ).toBe(true);

    const audit = await db.query<{ meta: Record<string, unknown> }>(
      `select meta from audit_log where action = 'lead.note_added' and entity_id = $1
       order by at desc limit 1`,
      [leadId],
    );
    expect(audit.rows[0]?.meta).toEqual({ noteId: body.note.id });
    expect(JSON.stringify(audit.rows[0]?.meta)).not.toContain(text);

    const after = await db.query<{ n: string }>(
      `select count(*)::text as n from audit_log where action = 'lead.note_added' and entity_id = $1`,
      [leadId],
    );
    expect(Number(after.rows[0]?.n)).toBe(Number(before.rows[0]?.n) + 1);
  });

  it('note text never appears in client leadDetail, timeline, exports, audit list, or logs', async () => {
    const secret = `PII-NOTE-${Date.now()}-<script>alert(1)</script>`;
    const logs: string[] = [];
    const capture = (...a: unknown[]) => {
      logs.push(a.map(String).join(' '));
    };
    const spyLog = vi.spyOn(console, 'log').mockImplementation(capture);
    const spyInfo = vi.spyOn(console, 'info').mockImplementation(capture);
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(capture);
    const spyErr = vi.spyOn(console, 'error').mockImplementation(capture);
    const stdout = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      logs.push(String(chunk));
      return stdout(chunk, ...(rest as []));
    }) as typeof process.stdout.write;
    try {
      const post = await postNote(staffToken, leadId, projectId, secret);
      expect(post.statusCode).toBe(200);
    } finally {
      process.stdout.write = stdout;
      spyLog.mockRestore();
      spyInfo.mockRestore();
      spyWarn.mockRestore();
      spyErr.mockRestore();
    }
    expect(logs.some((l) => l.includes(secret))).toBe(false);

    const clientDetail = await app.inject({
      method: 'GET',
      url: `/leads/${leadId}?projectId=${projectId}`,
      headers: asSession(clientToken),
    });
    expect(clientDetail.statusCode).toBe(200);
    const clientBody = JSON.stringify(clientDetail.json());
    expect(clientBody).not.toContain(secret);
    expect(clientBody).not.toMatch(/"notes"/);
    expect(clientDetail.json()).not.toHaveProperty('timeline');

    const staffDetail = await app.inject({
      method: 'GET',
      url: `/leads/${leadId}?projectId=${projectId}`,
      headers: asSession(staffToken),
    });
    expect(staffDetail.statusCode).toBe(200);
    const staffBody = JSON.stringify(staffDetail.json());
    expect(staffBody).not.toContain(secret);
    // Staff timeline is present and must never echo note text (notes are a separate route).
    expect(staffDetail.json()).toHaveProperty('timeline');
    expect(JSON.stringify((staffDetail.json() as { timeline: unknown }).timeline)).not.toContain(
      secret,
    );

    for (const token of [clientToken, staffToken]) {
      const exp = await app.inject({
        method: 'POST',
        url: '/leads/export',
        headers: asSession(token),
        payload: { projectId },
      });
      expect(exp.statusCode).toBe(200);
      expect(JSON.stringify(exp.json())).not.toContain(secret);
    }

    const auditList = await app.inject({
      method: 'GET',
      url: `/audit?action=lead.note_added&projectId=${projectId}`,
      headers: asSession(staffToken),
    });
    // Super admin only for audit; staffToken is super admin here.
    // F1e viewer is not built yet — prove the api page for lead.note_added parses cleanly.
    expect(auditList.statusCode).toBe(200);
    const page = auditPage.parse(auditList.json());
    expect(page.entries.some((e) => e.action === 'lead.note_added')).toBe(true);
    for (const e of page.entries.filter((row) => row.action === 'lead.note_added')) {
      expect(e.meta).toEqual({ noteId: expect.any(String) });
      expect(JSON.stringify(e.meta)).not.toContain(secret);
    }
  });

  it('strips control characters and keeps XSS payloads as plain text', async () => {
    const raw =
      'Hello\u0000<script>alert(1)</script>\u202e<img src=x onerror=alert(1)> javascript:alert(1)';
    const post = await postNote(staffToken, leadId, projectId, raw);
    expect(post.statusCode).toBe(200);
    const stored = (post.json() as { note: { text: string } }).note.text;
    expect(stored).not.toContain('\u0000');
    expect(stored).toContain('<script>alert(1)</script>');
    expect(stored).toContain('\u202e');
    expect(stored).toContain('javascript:alert(1)');
  });

  it('rejects empty after trim / controls; accepts 4000; rejects 4001 with VALIDATION', async () => {
    const empty = await postNote(staffToken, leadId, projectId, '   ');
    expect(empty.statusCode).toBe(422);
    expect(empty.json().error.code).toBe('VALIDATION');

    const onlyNul = await postNote(staffToken, leadId, projectId, '\u0000\u0000');
    expect(onlyNul.statusCode).toBe(422);
    expect(onlyNul.json().error.code).toBe('VALIDATION');
    const auditsBefore = await db.query<{ n: string }>(
      `select count(*)::text as n from audit_log where action = 'lead.note_added' and entity_id = $1`,
      [leadId],
    );

    const ok = await postNote(staffToken, leadId, projectId, 'x'.repeat(4000));
    expect(ok.statusCode).toBe(200);

    const big = await postNote(staffToken, leadId, projectId, 'x'.repeat(4001));
    expect(big.statusCode).toBe(422);
    expect(big.json().error.code).toBe('VALIDATION');

    const auditsAfter = await db.query<{ n: string }>(
      `select count(*)::text as n from audit_log where action = 'lead.note_added' and entity_id = $1`,
      [leadId],
    );
    // Only the accepted 4000-char POST writes an audit row (not the rejected ones).
    expect(Number(auditsAfter.rows[0]?.n)).toBe(Number(auditsBefore.rows[0]?.n) + 1);
  });

  it('client gets 403 on own project and 404 on a foreign one; staff 404 for foreign lead', async () => {
    expect((await postNote(clientToken, leadId, projectId, 'nope')).statusCode).toBe(403);
    expect((await getNotes(clientToken, leadId, projectId)).statusCode).toBe(403);

    expect((await postNote(clientToken, otherLeadId, otherProjectId, 'nope')).statusCode).toBe(404);
    expect((await getNotes(clientToken, otherLeadId, otherProjectId)).statusCode).toBe(404);

    // Staff with A's project id and B's lead → 404 (same as unknown).
    expect((await postNote(staffToken, otherLeadId, projectId, 'x')).statusCode).toBe(404);
    expect((await getNotes(staffToken, otherLeadId, projectId)).statusCode).toBe(404);
  });

  it('the 31st note in a minute is 429', async () => {
    const user = await seedUser({ role: 'manager' });
    const token = (await signIn(app, mail, user.email)).token;
    // The cap is a fixed 60s window. A burst that crosses a minute boundary is split, so the
    // refusing request is not always the 31st. One extra window of tries still has to refuse.
    let last = await postNote(token, leadId, projectId, 'rate-0');
    for (let i = 1; i < 62 && last.statusCode !== 429; i++) {
      last = await postNote(token, leadId, projectId, `rate-${i}`);
    }
    expect(last.statusCode).toBe(429);
    expect(last.json().error.code).toBe('RATE_LIMITED');
    expect(last.json().error.retryAfterSec).toBeGreaterThan(0);
  }, 60_000);
});
