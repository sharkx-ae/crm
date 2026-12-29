// Fails when a screen reads the signed-in person (`useMe`) in the same component that renders RequireRoute or
// RequireSession. `useMe` throws once the session has ended, so the screen crashed instead of going to sign-in (M23-18).
// Read the role in a component inside the guard. Usage: node scripts/check-use-me.mjs [dir=src/app]
import { readFileSync } from 'node:fs';
import { walk } from './lib/files.mjs';
import { findUseMeOutsideGuard } from './lib/rules.mjs';

const files = walk(process.argv[2] ?? 'src/app', /\.tsx$/);
let failures = 0;
for (const file of files) {
  for (const hit of findUseMeOutsideGuard(readFileSync(file, 'utf8'))) {
    failures++;
    console.error(
      `${file}:${hit.line}  useMe() in the component that renders the session guard (read the role inside it)`,
    );
  }
}
if (failures) process.exit(1);
console.log(`use-me: ${files.length} files clean`);
