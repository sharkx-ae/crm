import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from '../../src/db/migrator.ts';
import { getTestDbUrl } from '../../src/lib/env.ts';

type Journal = {
  version: string;
  dialect: string;
  entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
};

const journal = JSON.parse(readFileSync('src/db/migrations/meta/_journal.json', 'utf8')) as Journal;

describe('migration journal', () => {
  it('keeps when strictly increasing so a later file is never skipped', () => {
    for (let i = 1; i < journal.entries.length; i++) {
      const prev = journal.entries[i - 1];
      const cur = journal.entries[i];
      expect(
        cur && prev && cur.when > prev.when,
        `${cur?.tag} when ${cur?.when} after ${prev?.tag}`,
      ).toBe(true);
    }
  });
});

// A database that already applied 0006 (origin/master) must still receive 0007 and 0008.
// Drizzle compares each file's `when` with the latest stored created_at, once.
const SCRATCH = 'sharkx_journal_scratch';

function adminUrl(): string {
  const url = new URL(getTestDbUrl());
  url.pathname = '/sharkx';
  return url.toString();
}

function scratchUrl(): string {
  const url = new URL(getTestDbUrl());
  url.pathname = `/${SCRATCH}`;
  return url.toString();
}

async function recreateScratch(): Promise<void> {
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`,
      [SCRATCH],
    );
    await admin.query(`drop database if exists ${SCRATCH}`);
    await admin.query(`create database ${SCRATCH}`);
  } finally {
    await admin.end();
  }
}

describe('migrate after 0006', () => {
  afterAll(async () => {
    const admin = new pg.Client({ connectionString: adminUrl() });
    await admin.connect();
    try {
      await admin.query(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`,
        [SCRATCH],
      );
      await admin.query(`drop database if exists ${SCRATCH}`);
    } finally {
      await admin.end();
    }
  });

  it('applies 0007 and 0008 when the latest stored migration is 0006', async () => {
    const cut = journal.entries.find((e) => e.tag === '0006_trusted_devices');
    expect(cut).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'sharkx-mig-'));
    const folder = join(dir, 'migrations');
    try {
      cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
      const partial: Journal = {
        ...journal,
        entries: journal.entries.filter((e) => e.idx <= (cut?.idx ?? 0)),
      };
      writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify(partial));
      await recreateScratch();
      const url = scratchUrl();
      const pool = new pg.Pool({ connectionString: url, max: 1 });
      try {
        await migrate(drizzle(pool), { migrationsFolder: folder });
      } finally {
        await pool.end();
      }
      await runMigrations(url);
      const check = new pg.Client({ connectionString: url });
      await check.connect();
      try {
        const csv = await check.query<{ n: string }>(
          `select count(*)::text as n from information_schema.tables where table_schema = 'public' and table_name = 'csv_imports'`,
        );
        const origins = await check.query<{ n: string }>(
          `select count(*)::text as n from information_schema.columns where table_name = 'lead_forms' and column_name = 'origins'`,
        );
        const position = await check.query<{ n: string }>(
          `select count(*)::text as n from pg_constraint where conname = 'pipeline_stages_project_position_unique'`,
        );
        expect(Number(csv.rows[0]?.n)).toBe(1);
        expect(Number(origins.rows[0]?.n)).toBe(1);
        expect(Number(position.rows[0]?.n)).toBe(1);
      } finally {
        await check.end();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
