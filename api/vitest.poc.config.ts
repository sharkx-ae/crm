import { defineConfig } from 'vitest/config';
import base from './vitest.config.ts';

// Proof-of-concept tests for the Release 1 security audit. They assert the safe behaviour and fail on the
// current tree. Kept out of `pnpm test` until the fixes land. Run: pnpm exec vitest run --config vitest.poc.config.ts
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/security-poc/**/*.test.ts'],
    exclude: ['node_modules/**'],
    testTimeout: 60_000,
  },
});
