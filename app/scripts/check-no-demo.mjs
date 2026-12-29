// M21 S1: fails when demo code comes back. Searches src and messages for the words of the spec's search and for imports
// of test code, and eas.json for a placeholder or a plain http address. The words that stay are in scripts/lib/rules.mjs.
// Usage: node scripts/check-no-demo.mjs [app dir=.]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { findDemo, findEasProblems } from './lib/rules.mjs';

const root = process.argv[2] ?? '.';
// Its own walk: every file type, and the generated contracts too (lib/files.mjs leaves those out).
const filesIn = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });

const files = ['src', 'messages'].flatMap((dir) => filesIn(join(root, dir)));
let failures = 0;
const fail = (text) => {
  failures++;
  console.error(text);
};
for (const file of files) {
  const path = relative(root, file).split(sep).join('/');
  for (const hit of findDemo(readFileSync(file, 'utf8'), path))
    fail(`${path}:${hit.line}  ${hit.text} (no demo code in the app: docs/specs/M21)`);
}
for (const problem of findEasProblems(readFileSync(join(root, 'eas.json'), 'utf8')))
  fail(`eas.json  ${problem}`);
if (failures) process.exit(1);
console.log(`no-demo: ${files.length} files and eas.json clean`);
