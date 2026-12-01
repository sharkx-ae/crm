import { describe, expect, it } from 'vitest';
import { csvField } from '../src/lib/csv.ts';
import { isSameOrigin } from '../src/lib/security.ts';

// Asserts the safe behaviour. Fails on the current tree. Not part of `pnpm test`.
// Run: pnpm exec vitest run --config vitest.poc.config.ts

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

describe('CSV formula guard', () => {
  it('neutralises every spreadsheet formula prefix, including the pipe', () => {
    expect(csvField('|cmd')).toMatch(/^'/);
    expect(csvField('\uFF1Dcmd')).toMatch(/^'/);
  });
});

describe('export same-origin', () => {
  it('rejects a top-level navigation (Sec-Fetch-Site: none) on the cookie-authenticated export', () => {
    expect(
      isSameOrigin(
        { headers: headers({ 'sec-fetch-site': 'none' }) },
        'https://app.sharkx.example',
      ),
    ).toBe(false);
  });
});
