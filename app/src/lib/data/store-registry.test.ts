import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projectStoreNames, signOutStoreNames } from './store-registry.ts';

// What is emptied through another store, so it is not on the list itself.
const THROUGH_ANOTHER = new Map([
  ['mediaCache', 'inboxStore'], // inboxStore.clear() empties the picture cache
  ['setupStore', 'integrationsStore'], // integrationsStore.clear() empties the half-edited field mapping
]);

// Every module-level `export const x = { ... clear ... }` in the data and clients folders is a store.
function storesWithClear(): string[] {
  const names: string[] = [];
  for (const dir of ['src/lib/data', 'src/lib/clients']) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const src = readFileSync(`${dir}/${file}`, 'utf8');
      for (const m of src.matchAll(/^export const (\w+) = \{([\s\S]*?)^\};/gm)) {
        if (/^\s*clear\b/m.test(m[2] ?? '')) names.push(m[1] as string);
      }
    }
  }
  return names;
}

describe('the list of stores that sign-out and a change of client project empty (M23-11)', () => {
  it('holds every store that has a clear(), except those emptied through another one', () => {
    const found = storesWithClear();
    expect(found.length).toBeGreaterThan(8); // the scan itself works
    const listed = new Set(signOutStoreNames());
    for (const name of found) {
      const via = THROUGH_ANOTHER.get(name);
      if (via) {
        expect(listed.has(via), `${name} is emptied through ${via}, which is not on the list`).toBe(
          true,
        );
      } else {
        expect(listed.has(name), `${name} has a clear() but is not in store-registry.ts`).toBe(
          true,
        );
      }
    }
  });

  it('empties the favicons at sign-out only, and every other store at both moments', () => {
    expect(signOutStoreNames()).toContain('faviconCache');
    expect(projectStoreNames()).not.toContain('faviconCache');
    for (const name of projectStoreNames()) expect(signOutStoreNames()).toContain(name);
  });

  it('the project provider reads the list and no longer clears stores one by one', () => {
    const src = readFileSync('src/lib/session/project-context.tsx', 'utf8');
    expect(src).toContain('clearForSignOut()');
    expect(src).toContain('clearForProjectChange()');
    expect(src).not.toMatch(
      /(leadStore|inboxStore|taskStore|reportsStore|pipelineStore)\.clear\(\)/,
    );
  });
});
