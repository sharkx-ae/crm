import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// E2E runs against production builds: `pnpm build && pnpm test:e2e` (in web/).
// Ports differ from dev (3000/4000) so a running dev server is never reused by mistake.
// - chromium: web + the real api (needs the local Postgres): tests/e2e/*.spec.ts
// - stubbed:  web + tests/e2e/support/fake-api.ts (no database): tests/e2e/stubbed/*.spec.ts (web plan §2.15)
const WEB_PORT = 3100;
const API_PORT = 4100;
const STUB_WEB_PORT = 3200;
const STUB_API_PORT = 4200;

// Set only for the scratch-database run (F15b). Unset, the api starts exactly as before, from api/.env.local.
// The scratch run does not load that file, so a Resend key there cannot send the sign-in codes.
const E2E_DB = process.env.E2E_DATABASE_URL;
const e2eApiEnv: Record<string, string> = E2E_DB
  ? {
      PORT: String(API_PORT),
      APP_ENV: 'local',
      APP_URL: `http://localhost:${WEB_PORT}`,
      DATABASE_URL: E2E_DB,
      EMAIL_FROM: 'SharkX CRM <no-reply@sharkx.local>',
      INTERNAL_API_TOKEN: internalToken(),
      TOKEN_ENC_KEY: `k1:${randomBytes(32).toString('base64')}`,
      META_APP_ID: '123456789012345',
      META_APP_SECRET: 'e2e-meta-secret-not-real',
      META_WEBHOOK_VERIFY_TOKEN: 'e2e-verify-token-32chars-minimum',
      LOG_LEVEL: 'info',
    }
  : { PORT: String(API_PORT) };

function internalToken(): string {
  const file = new URL('./.env.local', import.meta.url);
  if (!existsSync(file)) {
    throw new Error('web/.env.local is required so the scratch api can share INTERNAL_API_TOKEN');
  }
  const token = parseEnv(readFileSync(file, 'utf8')).INTERNAL_API_TOKEN;
  if (!token || token.length < 32) throw new Error('INTERNAL_API_TOKEN missing in web/.env.local');
  return token;
}

export default defineConfig({
  testDir: './tests/e2e',
  // Traces and failure artifacts only: Playwright empties this folder on every run, so the review screenshots
  // (test-results/screens) live next to it and survive.
  outputDir: './test-results/artifacts',
  timeout: 30_000,
  retries: 0,
  // One browser at a time. The sign-in limit is 5 attempts per 15 minutes, and this machine is short on RAM.
  workers: 1,
  reporter: 'list',
  projects: [
    {
      name: 'chromium',
      testIgnore: 'stubbed/**',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${WEB_PORT}` },
    },
    {
      name: 'stubbed',
      testMatch: 'stubbed/**/*.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${STUB_WEB_PORT}` },
    },
  ],
  webServer: [
    {
      command: E2E_DB ? 'node tests/e2e/support/start-api.mjs' : 'pnpm --dir ../api start',
      url: `http://localhost:${API_PORT}/health`,
      env: e2eApiEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `pnpm start --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/api/health`,
      env: { API_URL: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `node tests/e2e/support/fake-api.ts ${STUB_API_PORT}`,
      url: `http://localhost:${STUB_API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `pnpm start --port ${STUB_WEB_PORT}`,
      url: `http://localhost:${STUB_WEB_PORT}/api/health`,
      env: { API_URL: `http://localhost:${STUB_API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
