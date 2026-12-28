import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A sheet that works on a lead loads it when it was never loaded (M23-29): both lead sheets use the one hook.
describe('the lead sheets load their own lead (M23-29)', () => {
  for (const file of ['lead-mark', 'lead-assign']) {
    it(`${file} uses useSheetLead and shows loading or an error, not an empty sheet`, () => {
      const src = readFileSync(`src/app/${file}.tsx`, 'utf8');
      expect(src).toContain('useSheetLead(');
      expect(src).toContain('LoadingState');
      expect(src).toContain('ErrorState');
      expect(src).not.toMatch(/useStoredLead\(/);
    });
  }
});
