# F15e S4 · Production-Readiness Checklist

Tick each line against staging, then confirm the environment lines on production (read-only: Railway dashboard and `curl`; never run `db:migrate` from a laptop against staging or production).

Legend: `[x]` verified in codebase/local audit · `[ ]` pending live staging / production console verification.

## Secrets and config

- [x] Every secret is a Railway variable, none in git (`node scripts/security-scan.mjs` confirms 0 secret hits; `.env*` git-ignored except `.env*.example`).
- [ ] Production secrets differ from staging for `INTERNAL_API_TOKEN`, `TOKEN_ENC_KEY`, session and webhook secrets, `DATABASE_URL`, Resend, Meta, Google, TikTok, LinkedIn, Snapchat.
- [ ] `INTERNAL_API_TOKEN` is at least 32 random bytes and is known only to web and api; a rotation was rehearsed once.
- [ ] `TOKEN_ENC_KEY` is set on api and worker in production (`k1:<32-byte-base64>`), backed up in the password manager, and the sealed-token round trip works after a restart.
- [ ] `APP_ENV=production`, `NODE_ENV=production`, no debug flags, no test endpoints, no seed or demo data loaded, `is_test` leads excluded.
- [x] `lib/env.ts` fails fast on any missing or weak value; a deliberately wrong value stops boot (`api/src/lib/env.ts`, `web/src/lib/env.ts`, tested in `env.test.ts`).
- [ ] Meta and Google apps: App Secret not shared, redirect URIs exact, webhook verify token random, test users removed from production apps.

## Database

- [x] App connects as a non-superuser role without `BYPASSRLS` (`app_user` / `app_system` via `withTenant()` / `withSystem()`; `api/tests/rls/no-raw-pool.test.ts` enforces zero raw pool usage); migrations run through the pre-deploy step (`api/railway.json` `preDeployCommand: ["pnpm db:migrate"]`), never from a laptop.
- [x] RLS is forced on every tenant table (`api/tests/rls/structure.test.ts` + `api/tests/rls/isolation.test.ts` cover all 19 registered tenant tables plus `project_members`, `audit_log`, `users`).
- [ ] Postgres is reachable only inside Railway's private network (public proxy disabled); TLS to the database is on. (Database is in `us-east`; legal pages state this.)
- [x] Automatic backups on, local restore drill passed (`node scripts/backup-drill.mjs`, F15.6), backup retention and restore procedure written in [docs/BACKUP-RESTORE.md](../BACKUP-RESTORE.md). *(Confirm Railway automatic backups enabled on production.)*
- [x] `audit_log` is insert-only for the app role (`0002_roles_rls.sql:182` grants `SELECT, INSERT` only; proven by `api/tests/rls/audit-insert-only.test.ts`).

## Network and platform

- [ ] Only the web service has a public domain for people; the api public domain serves only `/health`, `/webhooks/*`, `/forms/:key` and `/oauth/:platform/callback` (all else 404 without `x-internal-token`); the worker (`api/railway.worker.json`) has no public domain.
- [ ] HTTP redirects to HTTPS; HSTS with `includeSubDomains` set (`web/next.config.ts` + `api/src/lib/http/plugin.ts`); `www` and apex both handled; staging hostname not indexed (`noindex` plus auth).
- [x] Rate limits are on for login (per-email + per-IP, R1-02 fixed), code send, reset, token confirm/accept (R1-01 fixed), invites (F15e-09 / R1-09 fixed), forms (per-IP + per-key), webhooks (rejected requests per-IP), and inbox/notes; BFF uses last `X-Forwarded-For` hop behind Railway (`web/src/lib/security.ts:22-31`).
- [x] Health checks do not leak `commit`, `appEnv`, or integration credentials publicly (F15e-10 / R1-10 fixed in `api/src/routes/health.ts` and `web/src/app/api/health/route.ts`).
- [x] Resource limits (request body size 256 KiB default, 5 MiB CSV/Meta webhook, 1 MiB other webhooks, 32 KiB public forms; 30 s request timeout; 10 s connection timeout) are enforced (`api/src/lib/http/plugin.ts:57-61`); the 32 MiB scrypt path is token-checked and rate-limited before hashing (R1-01 fixed).

## People and access

- [ ] Railway, GitHub, Resend, Meta, Google and domain registrar accounts: 2FA on, named owners, no shared logins, departing-developer offboarding list written.
- [ ] GitHub: branch protection on `main` (no direct push, no force-push), secret scanning and push protection on, Dependabot/Renovate alerts on, Actions permissions least-privilege (`contents: read`), actions pinned to a version.
- [ ] At least two super admins exist; break-glass procedure is in the runbook.
- [ ] Alert inbox receives a test alert; on-call owner named for the first two weeks after go-live.

## Monitoring and response

- [ ] `error_log` and the alert email work in production (send one test).
- [x] Incident checklist exists in [docs/HANDOVER.md](../HANDOVER.md): revoke sessions, rotate secrets, disable a client user, disconnect an integration, who to tell and in what time frame.
- [x] Monthly dependency-update routine is written in [docs/HANDOVER.md](../HANDOVER.md) (`pnpm audit --prod` + `node scripts/security-scan.mjs`).

## Sign-off

- **Alex (API / Infra):** _pending live staging & production console checks_
- **John (Web / Client role):** _pending live staging & production console checks_
- **Vansh (Risk acceptance):** _see [audit-report.md](audit-report.md)_
