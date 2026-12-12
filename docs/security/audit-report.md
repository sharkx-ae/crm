# F15e · Whole-Portal Security Audit Report

- **Date:** 2026-12-10
- **Spec:** [docs/specs/F15e-security-audit-scans.md](../specs/F15e-security-audit-scans.md) (Tracker `F15.9`)
- **Scope:** Full YAN CRM portal (`web/` Next.js 16.4 BFF, `api/` Fastify 5 + pg-boss worker, Postgres 18 RLS migrations `0000`–`0015`, ~83 API routes, ~46 Server Actions, 9 BFF route handlers, webhooks, OAuth, connectors, Railway configs, and GitHub Actions workflow).
- **Tools & versions:** Node `v26.13.0`, `pnpm audit --prod` (`pnpm@10.34.9`), custom zero-dependency wrapper `scripts/security-scan.mjs` (lint-level security grep + secret pattern scan + external scanner runner), Biome `2.6.8`, Vitest `5.1.1`. Containerized external scanners (`gitleaks`, `trivy`, `semgrep`, `actionlint`) and OWASP ZAP staging scan are wired in `scripts/security-scan.mjs`, `.github/workflows/ci.yml`, and [s2-dynamic-runbook.md](s2-dynamic-runbook.md) and pending Docker daemon / live staging availability.

## Severity Summary

| Severity | Found | Fixed | Accepted / Deferred | Open |
|---|---|---|---|---|
| Critical | 0 | 0 | 0 | 0 |
| High | 2 (R1-01, R1-02) | 2 | 0 | 0 |
| Medium | 3 | 3 | 0 | 0 |
| Low | 8 (R1-03..R1-10) | 7 | 1 (`F15e-11` / R1-08) | 0 |
| Info | 1 | 0 | 1 (`F15e-13`) | 0 |

**Blocking findings open:** 0 Critical, 0 High.

## Findings Register

| ID | Severity | Area | File:line | Exploit / Issue | Fix | Owner | Status |
|---|---|---|---|---|---|---|---|
| F15e-01 | Medium | BFF / Input | `web/src/app/api/projects/[projectId]/csv-imports/route.ts:25,35,39` | `projectId` was interpolated directly into the internal API path without UUID validation, and responses omitted `Cache-Control: no-store`. | Validate `projectId` with `z.uuid()` (422 on invalid) and set `cache-control: no-store` on all responses. Regression test in `csv-imports/route.test.ts`. | John | Fixed |
| F15e-02 | Medium | Outbound / SSRF | `api/src/modules/integrations/_shared/http.ts:83-94`, `api/src/modules/whatsapp/graph.ts:75-85` | Outbound platform `fetch` calls did not disable redirects (`redirect: 'error'`) or cap response body size, risking redirect-based SSRF or memory exhaustion from an oversized upstream body. | Enforced `redirect: 'error'` and a 5 MiB `MAX_RESPONSE_BYTES` cap in `jsonFetch` and `graph.ts#call`. Regression test in `http-security.test.ts`. | Alex | Fixed |
| F15e-03 | Medium | BFF / Headers | `web/src/proxy.ts:47-53` | Authenticated (`protected`) HTML document responses did not emit an explicit `Cache-Control: private, no-store` header. | Set `cache-control: private, no-store` for `kind === 'protected'` responses in `web/src/proxy.ts`. | John | Fixed |
| F15e-04 | Low | Authz (R1-03) | `api/src/modules/auth/users.ts:210-214` | Manager calling `POST /users/:id/status` received 403 for a real manager UUID vs 404 for a random UUID (staff ID oracle). | Return `NOT_FOUND` (404) when a manager lacks permission on the target user. Regression test in `api/tests/http/f15e-regressions.test.ts`. | Alex | Fixed |
| F15e-05 | Low | Auth (R1-04) | `api/src/modules/auth/service.ts:148-164` | Once `code_send` (3/10 min) was exhausted, a wrong password returned 401 while the right password returned 429 (password oracle). | Return `UNAUTHENTICATED` (401) when `code_send` is exhausted during `login()`. Regression test in `api/tests/http/f15e-regressions.test.ts`. | Alex | Fixed |
| F15e-06 | Low | Input / CSV (R1-05) | `web/src/lib/csv.ts:3` | Spreadsheet formula guard missed leading pipe `\|` and fullwidth equals `\uFF1D`. | Extended `FORMULA` regex to `/^[=+\-@\t\r\|\uFF1D]/` while keeping the E.164 phone exception. Regression test in `web/src/lib/csv.test.ts`. | John | Fixed |
| F15e-07 | Low | BFF / CSRF (R1-06) | `web/src/lib/security.ts:79-83` | `isSameOrigin` allowed `Sec-Fetch-Site: none` (top-level navigation) on cookie-authenticated BFF API endpoints including CSV export. | Restricted `Sec-Fetch-Site` in `isSameOrigin` to `same-origin` only. Regression test in `web/src/lib/security.test.ts`. | John | Fixed |
| F15e-08 | Low | Authz (R1-07) | `api/src/modules/projects/create.ts:60` | `createProject` relied solely on the route gate and did not re-check `can(session, 'project.create')`. | Added `can(session, 'project.create')` check at the top of `createProject`. Regression test in `api/tests/http/f15e-regressions.test.ts`. | John | Fixed |
| F15e-09 | Low | Auth (R1-09) | `api/src/modules/auth/users.ts:74`, `api/src/lib/rate-limit/index.ts` | `inviteUserTx` had no rate limit, allowing a manager or stolen session to flood invite emails. | Added `inviteActor` (20/h) and `inviteTarget` (5/h) rate limits in `inviteUserTx`. | Alex | Fixed |
| F15e-10 | Low | BFF / API (R1-10) | `api/src/routes/health.ts`, `web/src/app/api/health/route.ts` | Public `/health` and `/api/health` leaked `commit` SHA and `appEnv`. | Removed `commit` and `appEnv` from both public health responses. Regression assertion in `api/tests/health.test.ts`. | Both | Fixed |
| F15e-11 | Low | Tenant DB (R1-08) | `api/src/db/migrations/0002_roles_rls.sql:93` | `leads` is registered `client_access = 'write'`, allowing the client DB role to `UPDATE` non-status columns if a route ever called `UPDATE leads` via `withTenant`. No HTTP route does (`changeStatus` runs in `withSystem` after scoped read). | Restrict client `UPDATE` on `leads` to `(status, status_seq, reason)` via a DB migration/trigger in the next migration window when Postgres is online. | Alex | Accepted (low risk; no reachable HTTP path; review before R2) |
| F15e-12 | High | Auth (R1-01, R1-02) | `api/src/modules/auth/service.ts`, `api/src/modules/auth/users.ts` | Prior R1 High findings: scrypt before token lookup on reset/invite (R1-01) and `x-client-ip` rotation bypassing login rate limit (R1-02). | Verified already fixed (`allowPasswordSet` + `token_use` IP limit before `hashNewPassword`; per-email + per-IP atomic login buckets). Migrated R1-02 regression into `api/tests/http/f15e-regressions.test.ts`. | Alex | Fixed (verified) |
| F15e-13 | Info | Tooling / S2 | Local workstation | Docker daemon was stopped locally and staging URL was not provided in this session, so containerized scanners (`gitleaks`, `trivy`, `semgrep`, `actionlint`) and S2 ZAP/TLS checks were not executed live yet. | Wired `scripts/security-scan.mjs`, `.github/workflows/ci.yml` `security-scan` job, and [s2-dynamic-runbook.md](s2-dynamic-runbook.md). Run once Docker Desktop is up and staging is live before F15d go-live. | Both | Deferred to staging window (review before F15d) |

## S3 Manual Review Summary (14 Areas)

1. **Auth & sessions:** R1-01..R1-10 re-verified (9 fixed, 1 Low accepted). `F1c-remember-device` (`api/src/modules/auth/devices.ts`) uses 30-day sliding / 90-day hard cap, max 10 devices per user, sha256 storage, `__Host-sharkx_device` cookie, and revokes all devices on password reset or disable.
2. **Authorisation & tenant isolation:** `defineRoute` enforces `can()` + `audit` declarations on all ~83 API routes; `r1-route-isolation.test.ts`, `negative.test.ts`, `f15a-suite.test.ts`, and `f15e-regressions.test.ts` enforce cross-tenant 404 and client-safe allowlists.
3. **Webhooks & connectors:** Meta, Google, TikTok, and Snapchat webhooks all use encapsulated raw-buffer parsers with body limits (1–5 MiB), verify signatures/keys before storage, rate-limit rejected requests per IP, and return 404 when credentials are unset. Website form (`/api/forms/[key]`) caps body at 32 KiB, validates key regex, checks Origin allowlist + honeypot + per-IP/per-key rate limits, and returns uniform 204.
4. **OAuth & tokens:** Session-bound HMAC state + one-time browser cookie (`OAUTH_COOKIE`), fixed redirect URIs, AES-256-GCM sealing with `TOKEN_ENC_KEY` / `TOKEN_ENC_KEYS_OLD` rotation, and disconnect token deletion verified.
5. **Outbound requests (SSRF):** Fixed `F15e-02` (`redirect: 'error'` + 5 MiB response cap in `jsonFetch` and `graph.ts`). LinkedIn and Snapchat clients pin fixed HTTPS API hosts and refuse unverified paging links.
6. **Input & file handling:** Fixed `F15e-01` (CSV upload `projectId` UUID validation) and `F15e-06` (CSV formula guard for `|` and `\uFF1D`). Inbox renders messages as plain text (`structure.test.ts` forbids `dangerouslySetInnerHTML`).
7. **Injection:** All 4 `sql.raw` occurrences in `api/src` audited (`set local role app_user/app_system` literals and integer window offsets in reports).
8. **Worker & queue:** `api/src/worker/run-job.ts` parses Zod job payloads (IDs only), caps retries via pg-boss, strips `params:` before redacting errors, and reports to `error_log` only on final attempt.
9. **Business logic abuse:** Fixed `F15e-09` (invite rate limits). `changeStatus` locks lead row `FOR UPDATE` and treats identical status/reason as noop; `automation/engine.ts` uses `AsyncLocalStorage` re-entrancy guard (`passing`) to prevent rule loops; `setUserStatus` blocks disabling self or any `super_admin`.
10. **Identity abuse:** Fixed `F15e-05` (code-send exhaustion password oracle) and `F15e-04` (manager user-id oracle). Dummy scrypt hash runs on unknown users; password reset responds uniformly and delivers mail after response.
11. **Supply chain:** Frozen lockfiles, `onlyBuiltDependencies: ["esbuild"]` in both `package.json` files, no unpinned `npx` in `scripts/`, `pnpm audit --prod` 0 vulnerabilities in both `api/` and `web/`.
12. **Personal data rights & 13. Privacy/logging:** `redactString` strips emails/phones/tokens; `error_log` and request logs exclude PII and query strings; legal pages match hosting regions; Railway volume encryption covers message bodies at rest.
14. **Frontend:** Per-request CSP nonce with `'strict-dynamic'` and `frame-ancestors 'none'` (no `unsafe-inline`/`unsafe-eval` for scripts in production), 0 `target="_blank"` occurrences, `localStorage` holds only non-sensitive connect-pending timestamps, fixed `F15e-03` (`Cache-Control: private, no-store` on authenticated HTML) and `F15e-07` (`Sec-Fetch-Site: none` rejected).

## Linked Artifacts

- Scan summary: [docs/security/scan-summary.md](scan-summary.md)
- Production-readiness checklist: [docs/security/production-readiness.md](production-readiness.md)
- Staging dynamic scan runbook: [docs/security/s2-dynamic-runbook.md](s2-dynamic-runbook.md)
- Gitleaks allow-list: [docs/security/.gitleaks.toml](.gitleaks.toml)
- Handover incident checklist & monthly routine: [docs/HANDOVER.md](../HANDOVER.md)
