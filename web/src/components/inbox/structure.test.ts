import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const files = (root: string): string[] =>
  readdirSync(root).flatMap((name) => {
    const p = join(root, name);
    if (statSync(p).isDirectory()) return files(p);
    return name.endsWith('.tsx') || name.endsWith('.ts') ? [p] : [];
  });

const PHYSICAL =
  /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|float-left|float-right|border-l|border-r|rounded-l|rounded-r|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-/;

const FORBIDDEN_SEND =
  /<form\b|<textarea\b|contentEditable|type=["']text["']|<button[^>]*type=["']submit["']/;

// R8 (change order 2026-12-21): staff replies are allowed, through this one file and nowhere else in the inbox.
const SEND_PATH = new Set(['message-composer.tsx']);

const FORBIDDEN_CACHE = /use cache|unstable_cache|dangerouslySetInnerHTML/;

describe('inbox structure', () => {
  const sources = files(dir).filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'));

  it('has component files', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each(sources.filter((f) => !SEND_PATH.has(f.split(/[\\/]/).pop() ?? '')))(
    '%s has no composer / send path',
    (file) => {
      const src = readFileSync(file, 'utf8');
      // SearchField uses type="search", which is allowed; type="text" is not.
      expect(src, file).not.toMatch(FORBIDDEN_SEND);
    },
  );

  it.each(sources)('%s uses logical Tailwind only', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src, file).not.toMatch(PHYSICAL);
  });

  it.each(sources)('%s has no tenant-data cache or innerHTML', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src, file).not.toMatch(FORBIDDEN_CACHE);
  });
});
