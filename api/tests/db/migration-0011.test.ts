import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from '../../src/db/migrator.ts';
import { getTestDbUrl } from '../../src/lib/env.ts';

// F3c: 0010 is F3b's pending-names table, so the read-marker migration is 0011.
// Its journal clock must be newer than 0010 or drizzle skips the file.
type Journal = { entries: { idx: number; when: number; tag: string }[] };
const journal = JSON.parse(readFileSync('src/db/migrations/meta/_journal.json', 'utf8')) as Journal;
const SCRATCH = 'sharkx_mig0011_scratch';
const PREVIOUS_WHEN = 1795932219517;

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

let db: pg.Client;

beforeAll(async () => {
  const cut = journal.entries.find((e) => e.tag.startsWith('0010_'));
  expect(cut, 'journal has 0010').toBeTruthy();
  const dir = mkdtempSync(join(tmpdir(), 'sharkx-mig11-'));
  const folder = join(dir, 'migrations');
  try {
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const full = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as Journal;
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
  await runMigrations(withDb(SCRATCH));
  db = new pg.Client({ connectionString: withDb(SCRATCH) });
  await db.connect();
}, 60_000);

afterAll(async () => {
  await db?.end();
  await dropScratch();
});

describe('migration 0011', () => {
  it('journal entry 0011 is strictly after 0010 and every earlier entry', () => {
    const entry = journal.entries.find((e) => e.tag.startsWith('0011_'));
    expect(entry, 'journal has a 0011 entry').toBeTruthy();
    expect(entry?.when).toBeGreaterThan(PREVIOUS_WHEN);
    expect(entry?.when).toBeGreaterThan(1795887750329);
    for (const prev of journal.entries.filter((e) => (entry ? e.idx < entry.idx : false))) {
      expect(entry?.when, prev.tag).toBeGreaterThan(prev.when);
    }
  });

  it('applies the table, unique key, foreign keys, policies and registry row', async () => {
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'wa_conversation_reads' order by column_name`,
    );
    expect(columns.rows.map((r) => r.column_name)).toEqual([
      'conversation_id',
      'id',
      'last_read_at',
      'project_id',
      'updated_at',
      'user_id',
    ]);

    const unique = await db.query(
      `select 1 from pg_constraint where conname = 'wa_conversation_reads_conversation_user' and contype = 'u'`,
    );
    expect(unique.rowCount).toBe(1);

    const fks = await db.query<{ conname: string }>(
      `select conname from pg_constraint
       where conrelid = 'wa_conversation_reads'::regclass and contype = 'f' order by conname`,
    );
    expect(fks.rows.map((r) => r.conname)).toEqual([
      'wa_conversation_reads_conversation_id_wa_conversations_id_fk',
      'wa_conversation_reads_project_id_projects_id_fk',
      'wa_conversation_reads_user_id_users_id_fk',
    ]);

    const policies = await db.query<{ policyname: string }>(
      `select policyname from pg_policies where tablename = 'wa_conversation_reads' order by policyname`,
    );
    expect(policies.rows.map((r) => r.policyname)).toEqual([
      'tenant_delete',
      'tenant_insert',
      'tenant_read',
      'tenant_update',
    ]);

    const access = await db.query<{ client_access: string }>(
      `select client_access from tenant_tables where table_name = 'wa_conversation_reads'`,
    );
    expect(access.rows).toEqual([{ client_access: 'write' }]);
  });

  it('db:generate on the final schema is a no-op', () => {
    const out = execFileSync(
      'node',
      ['--env-file-if-exists=.env.local', 'node_modules/drizzle-kit/bin.cjs', 'generate'],
      { encoding: 'utf8' },
    );
    expect(out).toContain('No schema changes');
  }, 30_000);
});
