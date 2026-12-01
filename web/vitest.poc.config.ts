import { defineConfig } from 'vitest/config';

// Proof-of-concept tests for the Release 1 security audit. They assert the safe behaviour and fail on the
// current tree. Kept out of `pnpm test` (that config only includes src/**). Run:
// pnpm exec vitest run --config vitest.poc.config.ts
export default defineConfig({
  test: {
    environment: 'node',
    include: ['security-poc/**/*.test.ts'],
  },
});
