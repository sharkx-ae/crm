// Pre-push gate: checks only what your push changes.
//   node scripts/verify.mjs                (compares with origin/<your branch>, or origin/master for a local branch)
//   node scripts/verify.mjs --to master    (before bringing app-changes into master)
//   node scripts/verify.mjs --all          (every app)
//   node scripts/verify.mjs --plan         (only says what would run)
//
//   You changed                 It runs
//   web/ only                   web
//   api/ only                   api
//   app/ only                   app
//   api/src/contracts/          api, web and app (all of them use the contracts)
//   docs, tracker, scripts ...  no app; only the contracts sync check
//
// Only commits count. Uncommitted files are not in the push, so they never add an app; they are listed. With no commit
// to push yet, the uncommitted files are what is checked.
// "An app" means its `pnpm verify`: typecheck, lint and tests. app/ is skipped on a branch that does not have it.
// Exit code 0 = safe to push. Refuses when you are behind the branch you push to (git pull --rebase first).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const all = process.argv.includes('--all');
const planOnly = process.argv.includes('--plan');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const step = (msg) => console.log(`\n▶ ${msg}`);
const fail = (msg) => {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
};

const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor !== 26) console.warn(`! Node ${process.versions.node}: this project needs Node 26 (nvm use).`);

const has = (ref) => {
  try {
    git('rev-parse', '--verify', '--quiet', `refs/remotes/${ref}`);
    return true;
  } catch {
    return false;
  }
};
const toAt = process.argv.indexOf('--to');
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const target = toAt > -1 ? process.argv[toAt + 1] : has(`origin/${branch}`) ? branch : 'master';
if (!target || target.startsWith('-')) fail('--to needs a branch name, for example: --to master');
const base = `origin/${target}`;

step(`Checking you are up to date with ${base}`);
let fetched = false;
try {
  git('fetch', 'origin', target, '--quiet');
  fetched = true;
} catch {
  console.warn(`  could not fetch ${base} (offline?). Continuing without the freshness check.`);
}
if (fetched) {
  const behind = Number(git('rev-list', '--count', `HEAD..${base}`));
  if (behind > 0) {
    fail(
      `You are ${behind} commit(s) behind ${base}. Run: ${target === branch ? 'git pull --rebase' : `git merge ${base}`}`,
    );
  }
  console.log('  up to date');
}

const lines = (text) => text.split('\n').filter(Boolean);
// -z keeps odd file names whole; a rename also gives its old path.
const uncommitted = execFileSync('git', ['status', '--porcelain', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean)
  .map((l) => (/^[ MADRCUT?!]{2} /.test(l) ? l.slice(3) : l));
// An unknown base means we cannot tell what changed: check everything.
const committed = has(base) ? lines(git('diff', '--name-only', '--no-renames', `${base}...HEAD`)) : null;
const ahead = has(base) ? Number(git('rev-list', '--count', `${base}..HEAD`)) : 1;
const changed = committed === null ? [] : ahead > 0 ? committed : uncommitted;
const everything = all || committed === null;

const touches = (prefix) => changed.some((f) => f.startsWith(prefix));
const contracts = touches('api/src/contracts/') || touches('scripts/sync-contracts.mjs') || touches('.nvmrc');
const apps = [];
if (everything || contracts || touches('api/')) apps.push('api');
if (everything || contracts || touches('web/')) apps.push('web');
// The mobile app also generates its theme from the brand skill.
if (
  existsSync(join(root, 'app', 'package.json')) &&
  (everything || contracts || touches('app/') || touches('skills/yan-crm-brand-guidelines/'))
) {
  apps.push('app');
}

step(`What this push changes (${ahead > 0 ? `${ahead} commit(s)` : 'nothing committed yet: uncommitted files'})`);
console.log(`  checks to run: ${apps.length ? apps.join(', ') : 'none (no app code)'}`);
if (ahead > 0) {
  const loose = uncommitted.filter((f) => apps.some((app) => f.startsWith(`${app}/`)));
  if (uncommitted.length) console.log(`  not in this push: ${uncommitted.length} uncommitted file(s)`);
  if (loose.length) {
    console.warn(`  ! ${loose.length} of them are in an app being checked, so the tests see them too:`);
    for (const f of loose.slice(0, 10)) console.warn(`      ${f}`);
  }
}
if (planOnly) process.exit(0);

step('Contracts copy in sync');
const sync = spawnSync('node', [join('scripts', 'sync-contracts.mjs'), '--check'], { cwd: root, stdio: 'inherit' });
if (sync.status !== 0) fail('Run `node scripts/sync-contracts.mjs`, commit the result, then re-run.');

for (const app of apps) {
  step(`pnpm verify in ${app}/ (typecheck, lint, tests)`);
  const r = spawnSync('pnpm', ['verify'], { cwd: join(root, app), stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    const hint = app === 'api' ? ' (api tests need Postgres: cd api && docker compose up -d)' : '';
    fail(`${app} failed. Fix it before pushing${hint}.`);
  }
}

if (!apps.length) console.log('\nNo app code changed: nothing to test.');
console.log(`\n✔ Safe to push${apps.length ? ` (checked: ${apps.join(', ')})` : ''}: ${target === branch ? `git push origin ${target}` : `git push origin HEAD:${target}`}`);
