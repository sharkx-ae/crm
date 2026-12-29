// Fails on a fixed colour import outside src/theme (M24 S1): there are two themes, so colours come from useTheme() or
// themed() in src/theme/theme-context.tsx. Usage: node scripts/check-theme.mjs [dir=src]
import { readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { walk } from './lib/files.mjs';
import { findFixedColors } from './lib/rules.mjs';

const files = walk(process.argv[2] ?? 'src', /\.tsx?$/).filter(
  (f) => !f.includes(`${sep}theme${sep}`) && !/\.test\.tsx?$/.test(f),
);
let failures = 0;
for (const file of files) {
  for (const hit of findFixedColors(readFileSync(file, 'utf8'), file)) {
    failures++;
    console.error(
      `${file}:${hit.line}  fixed colour import "${hit.name}" (use useTheme() or themed() from src/theme/theme-context.tsx)`,
    );
  }
}
if (failures) process.exit(1);
console.log(`theme: ${files.length} files take their colours from the current theme`);
