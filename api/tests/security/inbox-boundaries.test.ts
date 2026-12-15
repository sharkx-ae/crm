import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/index.ts';
import { routeSpecs } from '../../src/lib/http/route.ts';
import { buildTestApp } from '../helpers/http.ts';

const rel = (f: string) => relative('.', f).replaceAll('\\', '/');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const inboxSources = () =>
  files('src/modules/whatsapp/inbox')
    .map(rel)
    .filter((f) => !f.endsWith('.test.ts'));

const INBOX_ROUTES = [
  'GET /projects/:projectId/inbox/chats',
  'GET /projects/:projectId/inbox/chats/:conversationId/messages',
  'GET /projects/:projectId/inbox/summary',
  'POST /projects/:projectId/inbox/chats/:conversationId/read',
];

describe('inbox boundaries', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    ({ app } = await buildTestApp());
  });

  afterAll(async () => {
    await app.close();
    await getPool().end();
  });

  it('imports none of the token, notes or lead-event modules', () => {
    const banned = /openToken|integrationTokens|graph\.ts|leadEvents|\bnotes\b/;
    const hits = inboxSources().filter((f) => banned.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });

  it('selects none of the staff-only or WhatsApp-secret columns', () => {
    const banned =
      /\b(ownerId|owner_id|stageId|stage_id|waMessageId|wa_message_id|wabaId|waba_id|phoneNumberId|phone_number_id)\b/;
    const hits = inboxSources().filter((f) => banned.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });

  it('logs nothing', () => {
    const hits = inboxSources().filter((f) =>
      /\b(?:log|console)\.(?:log|info|warn|error|debug)\b/.test(readFileSync(f, 'utf8')),
    );
    expect(hits).toEqual([]);
  });

  it('registers exactly the four read routes, and none sends a message', () => {
    const all = [...routeSpecs.keys()].filter((key) => key.includes('/inbox'));
    const inbox = all.filter((key) => !key.includes(' /m/v1/'));
    expect(inbox.sort()).toEqual([...INBOX_ROUTES].sort());
    // the phone's copies (M5) are the same four, each under /m/v1, and none sends either
    const phone = all
      .filter((key) => key.includes(' /m/v1/'))
      .map((key) => key.replace(' /m/v1', ' '));
    expect(phone.sort()).toEqual([...INBOX_ROUTES].sort());
    expect(all.some((key) => key.includes('send'))).toBe(false);
    const read = routeSpecs.get('POST /projects/:projectId/inbox/chats/:conversationId/read');
    expect(read?.audit).toBe('none');
  });
});
