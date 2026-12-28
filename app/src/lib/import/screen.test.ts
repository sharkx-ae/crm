import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The import screen cannot be drawn in a test, so these read its source for the decisions that must not be lost.
const screen = readFileSync('src/app/import-leads.tsx', 'utf8');

describe('the import screen follows the client project (M23-39)', () => {
  it('starts afresh for another project, so an old file or result never stands in the new one', () => {
    expect(screen).toMatch(/<Import\s+key=\{projectId\}/);
  });
});

describe('the import screen does not promise before it knows (M23-38)', () => {
  it('shows "you can leave" only for a confirmed start', () => {
    expect(screen).toContain('startConfirmed(');
    expect(screen).toMatch(/confirmed\s*\?[\s\S]*runningHint[\s\S]*runningUnsureHint/);
  });
});

describe('the check before Start names what it will do (M23-40)', () => {
  it('shows the client project, the file and where each column goes', () => {
    expect(screen).toContain('integrations.import.goesTo');
    expect(screen).toContain('fileName');
    expect(screen).toContain('columnRows(');
    expect(screen).toContain('targetLabel(');
  });
});
