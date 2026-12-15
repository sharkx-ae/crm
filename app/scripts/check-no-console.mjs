// Fails on console output in app code. A log line is where a token, a message body or a phone number leaks to a
// crash report or a log collector (M0: no PII in logs); the app has none and installs no crash reporter.
// Usage: node scripts/check-no-console.mjs [dir=src]
import { readFileSync } from 'node:fs';
import { walk } from './lib/files.mjs';
import { findConsole } from './lib/rules.mjs';

const files = walk(process.argv[2] ?? 'src', /\.tsx?$/);
let failures = 0;
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const hit = findConsole(line);
      if (hit) {
        failures++;
        console.error(
          `${file}:${i + 1}  ${hit} (app code never logs: no token, body or PII may reach a log)`,
        );
      }
    });
}
if (failures) process.exit(1);
console.log(`no-console: ${files.length} files clean`);
