import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The import screen cannot be drawn in a test, so these read its source for the decisions that must not be lost.
const screen = readFileSync('src/app/import-leads.tsx', 'utf8');

describe('the import screen follows the client project (M23-39)', () => {
  it('starts afresh for another project, so an old file or result never stands in the new one', () => {
    expect(screen).toMatch(/<Import\s+key=\{projectId\}/);
  });
});
