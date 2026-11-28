import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from '../../src/db/migrator.ts';
import { getTestDbUrl } from '../../src/lib/env.ts';

// F3b (plan §9.5): a database that already applied 0008 must receive 0009, and rows written before it must come out
// right (backfill, defaults). Own scratch database name: vitest runs files in parallel.
type Journal = { entries: { idx: number; tag: string }[] };
const journal = JSON.parse(readFileSync('src/db/migrations/meta/_journal.json', 'utf8')) as Journal;
const SCRATCH = 'sharkx_mig0009_scratch';

const withDb = (name: string): string => {
  const url = new URL(getTestDbUrl());
  url.pathname = `/${name}`;
  return url.toString();
};

async function admin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: withDb('sharkx') });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const dropScratch = () =>
  admin(async (c) => {
    await c.query(
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`,
      [SCRATCH],
    );
    await c.query(`drop database if exists ${SCRATCH}`);
  });

const ids = {
  project: randomUUID(),
  contact: randomUUID(),
  contact2: randomUUID(),
  number: randomUUID(),
  convA: randomUUID(),
  convB: randomUUID(),
  event: randomUUID(),
};

let db: pg.Client;
beforeAll(async () => {
  const cut = journal.entries.find((e) => e.tag.startsWith('0008_'));
  expect(cut).toBeTruthy();
  const dir = mkdtempSync(join(tmpdir(), 'sharkx-mig9-'));
  const folder = join(dir, 'migrations');
  try {
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const full = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as {
      entries: { idx: number }[];
    };
    writeFileSync(
      join(folder, 'meta', '_journal.json'),
      JSON.stringify({ ...full, entries: full.entries.filter((e) => e.idx <= (cut?.idx ?? 0)) }),
    );
    await dropScratch();
    await admin((c) => c.query(`create database ${SCRATCH}`));
    const pool = new pg.Pool({ connectionString: withDb(SCRATCH), max: 1 });
    try {
      await migrate(drizzle(pool), { migrationsFolder: folder });
    } finally {
      await pool.end();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Rows as 0008 left them: one conversation with in and out messages, one with none, one unprocessed webhook row.
  db = new pg.Client({ connectionString: withDb(SCRATCH) });
  await db.connect();
  await db.query(`insert into projects (id, name) values ($1, 'Scratch')`, [ids.project]);
  await db.query(
    `insert into contacts (id, project_id, phone_e164) values ($1, $3, '+971500000001'), ($2, $3, '+971500000002')`,
    [ids.contact, ids.contact2, ids.project],
  );
  await db.query(
    `insert into wa_numbers (id, project_id, phone_e164, phone_number_id, waba_id, sync_state, sync_pct)
     values ($1, $2, '+971500000099', 'pn-1', 'waba-1', 'done', 100)`,
    [ids.number, ids.project],
  );
  await db.query(
    `insert into wa_conversations (id, project_id, number_id, contact_id) values ($1, $3, $4, $5), ($2, $3, $4, $6)`,
    [ids.convA, ids.convB, ids.project, ids.number, ids.contact, ids.contact2],
  );
  for (const [wamid, dir, ts] of [
    ['m1', 'in', '2026-11-01T10:00:00Z'],
    ['m2', 'in', '2026-11-02T10:00:00Z'],
    ['m3', 'out', '2026-11-01T11:00:00Z'],
  ] as const) {
    await db.query(
      `insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, ts)
       values ($1, $2, $3, $4, 'customer', $5)`,
      [ids.project, ids.convA, wamid, dir, ts],
    );
  }
  await db.query(
    `insert into webhook_events (id, provider, external_id, payload) values ($1, 'meta', 'e1', '{}')`,
    [ids.event],
  );
  await runMigrations(withDb(SCRATCH));
});

afterAll(async () => {
  await db?.end();
  await dropScratch();
});

const one = async <T extends pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T> => {
  const r = await db.query<T>(sql, params);
  const row = r.rows[0];
  if (!row) throw new Error('no row');
  return row;
};

describe('migration 0009 on a database that already ran 0008', () => {
  it('adds the declined sync state', async () => {
    const r = await one<{ ok: boolean }>(
      `select 'declined' = any(enum_range(null::wa_sync_state)::text[]) as ok`,
    );
    expect(r.ok).toBe(true);
  });

  it('adds the columns and indexes', async () => {
    const cols = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and (table_name, column_name) in (
         ('wa_numbers','health'),('wa_numbers','health_reason'),('wa_numbers','health_at'),
         ('wa_numbers','sync_contacts_at'),('wa_numbers','sync_history_at'),('wa_numbers','sync_attempt_at'),
         ('wa_numbers','sync_last_chunk_at'),('wa_conversations','last_inbound_at'),
         ('wa_conversations','last_outbound_at'),('webhook_events','claimed_at'),
         ('webhook_events','swept_at'),('webhook_events','sweep_count'))`,
    );
    expect(cols.rowCount).toBe(12);
    const idx = await db.query<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public'
       and indexname in ('wa_conversations_unreplied_idx', 'webhook_events_unprocessed_idx')`,
    );
    expect(idx.rows.map((r) => r.indexname).sort()).toEqual([
      'wa_conversations_unreplied_idx',
      'webhook_events_unprocessed_idx',
    ]);
  });

  it('adds the system-only routing policy on wa_numbers and no other policy', async () => {
    const r = await db.query<{ policyname: string; cmd: string; roles: string[] }>(
      `select policyname::text, cmd, roles::text[] as roles from pg_policies
       where tablename = 'wa_numbers' and policyname not like 'tenant\\_%'`,
    );
    expect(r.rows).toEqual([
      { policyname: 'wa_numbers_route', cmd: 'SELECT', roles: ['app_system'] },
    ]);
  });

  it('backfills last_inbound_at and last_outbound_at from the messages', async () => {
    const a = await one<{ i: Date | null; o: Date | null }>(
      `select last_inbound_at as i, last_outbound_at as o from wa_conversations where id = $1`,
      [ids.convA],
    );
    expect(a.i?.toISOString()).toBe('2026-11-02T10:00:00.000Z');
    expect(a.o?.toISOString()).toBe('2026-11-01T11:00:00.000Z');
    const b = await one<{ i: Date | null; o: Date | null }>(
      `select last_inbound_at as i, last_outbound_at as o from wa_conversations where id = $1`,
      [ids.convB],
    );
    expect(b).toEqual({ i: null, o: null });
  });

  it('leaves an existing number connected with its sync state and no bookkeeping', async () => {
    const n = await one<Record<string, unknown>>(`select * from wa_numbers where id = $1`, [
      ids.number,
    ]);
    expect(n.health).toBe('connected');
    expect(n.sync_state).toBe('done');
    expect(n.sync_pct).toBe(100);
    for (const k of [
      'health_reason',
      'health_at',
      'sync_contacts_at',
      'sync_history_at',
      'sync_attempt_at',
      'sync_last_chunk_at',
    ]) {
      expect(n[k], k).toBeNull();
    }
  });

  it('leaves an existing webhook row unclaimed and unswept', async () => {
    const e = await one<{ claimed_at: Date | null; swept_at: Date | null; sweep_count: number }>(
      `select claimed_at, swept_at, sweep_count from webhook_events where id = $1`,
      [ids.event],
    );
    expect(e).toEqual({ claimed_at: null, swept_at: null, sweep_count: 0 });
  });
});
