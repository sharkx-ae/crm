import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the notes card of a lead (M23-28)', () => {
  const src = readFileSync('src/app/lead/[id].tsx', 'utf8');
  it('says so, with a way to try again, when the notes cannot be loaded', () => {
    expect(src).toMatch(/notes\.status === 'error'/);
    expect(src).toContain('leads.detail.notesError');
    expect(src).toMatch(/notes\.reload/);
  });
});
