import { defineConfig } from 'vitest/config';

// Logic only (tokens, i18n, api client, session store, env, the lint checks). Components are covered by
// typecheck, the checks in scripts/ and `pnpm bundle`: see docs/specs/M1-mobile-design-and-foundation.md D11.
export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'] },
});
