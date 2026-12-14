// Fails on a colour literal outside src/theme: components take colour from the roles (M0d). Usage: node scripts/check-no-hex.mjs [dir=src]
import { readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { walk } from './lib/files.mjs';
import { findColorLiteral } from './lib/rules.mjs';

const files = walk(process.argv[2] ?? 'src', /\.tsx?$/).filter(
  (f) => !f.includes(`${sep}theme${sep}`),
);
let failures = 0;
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const hit = findColorLiteral(line);
      if (hit) {
        failures++;
        console.error(
          `${file}:${i + 1}  colour literal "${hit}" (use a role from src/theme/theme.ts)`,
        );
      }
    });
}
if (failures) process.exit(1);
console.log(`no-hex: ${files.length} files clean`);
