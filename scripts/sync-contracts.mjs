// Copies api/src/contracts → web/src/contracts and app/src/contracts (generated copies, never edited by hand).
//   node scripts/sync-contracts.mjs          write the copies
//   node scripts/sync-contracts.mjs --check  exit 1 if a copy is stale (used by CI and verify.mjs)
// The mobile copy (app/) leaves out the *.test.ts files: they are tested once, in api/.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'api', 'src', 'contracts');
const targets = [
  { name: 'web', dir: join(root, 'web', 'src', 'contracts'), tests: true },
  { name: 'app', dir: join(root, 'app', 'src', 'contracts'), tests: false },
];
const HEADER =
  '// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.\n';
const check = process.argv.includes('--check');

const list = (dir, tests = true) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.ts') && (tests || !f.endsWith('.test.ts')))
        .sort()
    : [];
const text = (s) => s.replace(/\r\n/g, '\n');

let failed = false;
for (const { name, dir, tests } of targets) {
  // The mobile project may not exist on a checkout that predates it: nothing to keep in sync then.
  if (name === 'app' && !existsSync(join(root, 'app', 'package.json'))) continue;

  const wanted = new Map(
    list(src, tests).map((f) => [f, text(HEADER + readFileSync(join(src, f), 'utf8'))]),
  );
  const stale = [];
  for (const [f, content] of wanted) {
    const p = join(dir, f);
    if (!existsSync(p) || text(readFileSync(p, 'utf8')) !== content) stale.push(f);
  }
  for (const f of list(dir)) if (!wanted.has(f)) stale.push(`${f} (removed upstream)`);

  if (check) {
    if (stale.length) {
      console.error(`${name}/src/contracts is out of date: ${stale.join(', ')}`);
      failed = true;
    }
  } else {
    mkdirSync(dir, { recursive: true });
    for (const f of list(dir)) if (!wanted.has(f)) rmSync(join(dir, f));
    for (const [f, content] of wanted) writeFileSync(join(dir, f), content);
    console.log(`contracts synced to ${name}/ (${wanted.size} files)`);
  }
}
if (check) {
  if (failed) {
    console.error('Run: node scripts/sync-contracts.mjs');
    process.exit(1);
  }
  console.log('contracts in sync');
}
