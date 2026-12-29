// Fails on physical-direction styles (they break Arabic / French RTL in M6). Usage: node scripts/check-logical-styles.mjs [dir=src]
import { readFileSync } from 'node:fs';
import { walk } from './lib/files.mjs';
import { findPhysical } from './lib/rules.mjs';

const files = walk(process.argv[2] ?? 'src', /\.tsx?$/);
let failures = 0;
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const { match, why } of findPhysical(line)) {
        failures++;
        console.error(`${file}:${i + 1}  physical direction "${match}" (${why})`);
      }
    });
}
if (failures) process.exit(1);
console.log(`logical-styles: ${files.length} files clean`);
