import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { typography } from './theme.ts';

// M24 S2: no capitals and no wide letter spacing anywhere on the phone. MQL, SQL and CSV are capitals in the words
// themselves, so no style is ever needed to make them.
const src = join(import.meta.dirname, '..');
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
);

const offenders = (rule: RegExp) =>
  files
    .filter((f) => rule.test(readFileSync(join(src, f), 'utf8')))
    .map((f) => relative(src, join(src, f)));

describe('sentence case (M24 S2)', () => {
  it('reads the app sources', () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it('no style sets capitals', () => {
    expect(offenders(/textTransform\s*:\s*['"](uppercase|capitalize)/)).toEqual([]);
    expect(offenders(/fontVariant\s*:\s*\[[^\]]*small-caps/)).toEqual([]);
  });

  it('no style spaces letters wide', () => {
    // Only the big title and the lock screen's digits are drawn tighter.
    expect(offenders(/letterSpacing\s*:\s*[1-9]/)).toEqual([]);
  });

  it('no text variant is in capitals or spaced out', () => {
    for (const [name, variant] of Object.entries(typography)) {
      expect(variant, name).not.toHaveProperty('textTransform');
      expect('letterSpacing' in variant ? variant.letterSpacing : 0, name).toBeLessThanOrEqual(0);
    }
  });
});
