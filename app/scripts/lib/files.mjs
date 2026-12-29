import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every file under `dir` whose path matches `pattern`, minus generated and copied code (contracts, *.generated.ts). */
export function walk(dir, pattern) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === 'contracts' || name === 'node_modules') continue;
      out.push(...walk(path, pattern));
    } else if (
      pattern.test(path) &&
      !/\.generated\.ts$/.test(path) &&
      !/\.test\.tsx?$/.test(path)
    ) {
      out.push(path);
    }
  }
  return out;
}
