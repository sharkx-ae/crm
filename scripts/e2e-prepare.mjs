// Prepares the scratch database for the real-api Playwright flows (F15b).
// Refuses the dev database "sharkx" and the Vitest database "sharkx_test".
// Usage, from the repo root, with Docker Postgres already up:
//   $env:SEED_PASSWORD = '<12+ throwaway characters>'
//   node scripts/e2e-prepare.mjs
import { execFileSync } from 'node:child_process';

const NAME = 'sharkx_e2e';
const url = `postgres://sharkx:sharkx@localhost:5433/${NAME}`;
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 12) {
  throw new Error('set SEED_PASSWORD to 12 or more characters in the environment');
}

function container() {
  const name = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .find((line) => line.includes('postgres'));
  if (!name) throw new Error('the Postgres container is not running');
  return name;
}

const pg = container();
const psql = (database, sql) =>
  execFileSync(
    'docker',
    ['exec', '-i', pg, 'psql', '-U', 'sharkx', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql],
    { stdio: 'inherit' },
  );

psql('postgres', `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${NAME}' AND pid <> pg_backend_pid()`);
psql('postgres', `DROP DATABASE IF EXISTS ${NAME}`);
psql('postgres', `CREATE DATABASE ${NAME} OWNER sharkx`);

const env = { ...process.env, DATABASE_URL: url, APP_ENV: 'local', SEED_PASSWORD: password };
const pnpm = (args) =>
  execFileSync(process.platform === 'win32' ? 'cmd.exe' : 'pnpm', process.platform === 'win32' ? ['/d', '/s', '/c', 'pnpm', ...args] : args, {
    cwd: 'api',
    env,
    stdio: 'inherit',
  });
pnpm(['db:migrate']);
pnpm(['db:seed', '--reset']);

const hash = execFileSync(
  process.execPath,
  ['--input-type=module', '-e', "import { hashPassword } from './src/lib/crypto/index.ts'; process.stdout.write(await hashPassword(process.env.SEED_PASSWORD))"],
  { cwd: 'api', env, encoding: 'utf8' },
);
const safe = hash.replaceAll("'", "''");
psql(
  NAME,
  `INSERT INTO users (email, name, role, status, pw_hash) VALUES ('e2e-admin@sharkx.test', 'E2E Admin', 'super_admin', 'active', '${safe}')`,
);
console.log(`scratch database ${NAME} is migrated, seeded, and has e2e-admin@sharkx.test`);
