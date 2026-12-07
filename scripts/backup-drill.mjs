// Local backup and restore drill (F15c). Scratch databases only.
// Never touches the dev database "sharkx", and never a Railway database.
// Usage (from the repo root, Postgres container already up):
//   node scripts/backup-drill.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = 'sharkx_drill';
const DST = 'sharkx_drill_restored';
const FORBIDDEN = new Set(['sharkx', 'sharkx_test', 'sharkx_e2e']);

if (FORBIDDEN.has(SRC) || FORBIDDEN.has(DST)) {
  throw new Error('refusing to use a protected database name');
}

function container() {
  const name = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .find((line) => line.includes('postgres'));
  if (!name) throw new Error('the Postgres container is not running');
  return name;
}

const pg = container();

function psql(database, sql) {
  return execFileSync(
    'docker',
    ['exec', '-i', pg, 'psql', '-U', 'sharkx', '-d', database, '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-c', sql],
    { encoding: 'utf8' },
  ).trim();
}

function recreate(name) {
  const run = (sql) =>
    execFileSync(
      'docker',
      ['exec', '-i', pg, 'psql', '-U', 'sharkx', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql],
      { stdio: 'inherit' },
    );
  run(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}' AND pid <> pg_backend_pid()`);
  run(`DROP DATABASE IF EXISTS ${name}`);
  run(`CREATE DATABASE ${name} OWNER sharkx`);
}

console.log(`container ${pg}`);
recreate(SRC);

const url = `postgres://sharkx:sharkx@localhost:5433/${SRC}`;
execFileSync(
  process.platform === 'win32' ? 'cmd.exe' : 'pnpm',
  process.platform === 'win32' ? ['/d', '/s', '/c', 'pnpm', 'db:migrate'] : ['db:migrate'],
  {
    cwd: 'api',
    env: { ...process.env, DATABASE_URL: url, APP_ENV: 'local' },
    stdio: 'inherit',
  },
);

const seed = `
INSERT INTO users (id, email, name, role, status) VALUES
  ('11111111-1111-4111-8111-111111111111', 'drill-a@example.test', 'Drill A', 'client', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'drill-b@example.test', 'Drill B', 'client', 'active');
INSERT INTO projects (id, name) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Drill Client A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Drill Client B');
INSERT INTO project_members (project_id, user_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222');
INSERT INTO contacts (id, project_id, name) VALUES
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ada'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Bea');
INSERT INTO leads (id, project_id, contact_id, source) VALUES
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'website'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'website');
`;
psql(SRC, seed);

function counts(database) {
  const projects = psql(database, 'SELECT count(*) FROM projects');
  const leads = psql(database, 'SELECT count(*) FROM leads');
  const users = psql(database, 'SELECT count(*) FROM users');
  return { projects, leads, users };
}

function isolation(database) {
  const out = psql(
    database,
    `BEGIN;
     SET LOCAL ROLE app_user;
     SELECT set_config('app.user_id', '11111111-1111-4111-8111-111111111111', true);
     SELECT set_config('app.role', 'client', true);
     SELECT count(*) FROM leads;
     COMMIT;`,
  );
  const count = out.split(/\r?\n/).find((line) => /^\d+$/.test(line));
  if (!count) throw new Error(`no lead count in isolation output:\n${out}`);
  return count;
}

const before = counts(SRC);
const seen = isolation(SRC);
console.log('source counts', before, 'client A leads', seen);
if (before.projects !== '2' || before.leads !== '2' || seen !== '1') {
  throw new Error(`source proof failed: ${JSON.stringify(before)} isolation ${seen}`);
}

const dir = mkdtempSync(join(tmpdir(), 'sharkx-drill-'));
const dump = '/tmp/sharkx-drill.dump';
try {
  execFileSync('docker', ['exec', pg, 'pg_dump', '-U', 'sharkx', '-d', SRC, '-Fc', '-f', dump]);
  recreate(DST);
  execFileSync('docker', ['exec', pg, 'pg_restore', '-U', 'sharkx', '-d', DST, '--no-owner', dump]);
  const after = counts(DST);
  const seenAfter = isolation(DST);
  console.log('restored counts', after, 'client A leads', seenAfter);
  if (after.projects !== before.projects || after.leads !== before.leads || after.users !== before.users) {
    throw new Error(`counts differ: ${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
  }
  if (seenAfter !== seen) throw new Error(`isolation differs: ${seen} vs ${seenAfter}`);
  console.log('drill ok');
} finally {
  execFileSync('docker', ['exec', pg, 'rm', '-f', dump]);
  rmSync(dir, { recursive: true, force: true });
}
