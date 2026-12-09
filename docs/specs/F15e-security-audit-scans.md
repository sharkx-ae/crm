# F15e · Whole-portal security audit, scans and production hardening
Owner: Both (Alex runs the scans, infrastructure and api; John runs the web, browser and client-role checks) · Days 22–23 (before F15d starts) · Release none (hardening) · Tracker: F15.9 · PRD: [F15](../PRD.md#f15)

## Goal
One audit of the whole portal (web, api, worker, database, webhooks, Railway and the domain) ends with a written report, every High and Critical finding fixed or accepted in writing, and a production-readiness checklist signed before F15d goes live.

## Why this spec exists
- [R1-security-audit](R1-security-audit.md) covered only the Release 1 surface (sign-in, invites, clients, leads, Overview). It was a manual report. It did not look at WhatsApp, Meta, Google, TikTok, LinkedIn, Snapchat, website forms, CSV import, the conversion outbox, the hub, OAuth, automation, or the deployed environment.
- [F15a](F15a-security-fixtures.md) proves isolation and webhook safety with tests. It is not a scan and does not look at dependencies, images, secrets history, headers on the live domain, or configuration.
- `pnpm audit --prod` is `continue-on-error` in CI, and CI is paused, so nothing scans on its own today.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Automated scans: dependencies, secrets, static code, configuration, container | F15.9 | 1 d |
| S2 | Dynamic scan of staging (ZAP) and live TLS / header checks | F15.9 | 0.5 d |
| S3 | Manual review of every surface added after Release 1 | F15.9 | 1 d |
| S4 | Production-readiness checklist (config, secrets, database, network, email, backups) | F15.9 | 0.5 d |
| S5 | Triage, fixes, regression tests, report and sign-off | F15.9 | 1 d |

Total about 4 person-days across two people, inside D22–23, with no slack: John is also on F15b and F15f, Alex on F15g and F15c. If time runs short, drop in this order: S1 licence and unused-dependency checks, S3 areas 10 to 14 except the frontend CSP check, S2 email checks. Critical and High findings are never dropped. Fixes beyond the window go to F15d as P1/P2 bugs. S2 needs the staging from F15c (F15.1), so it runs on D23; F15c must have staging up by the end of D22.

## Rules for every scan
- **Tools are run, not installed into the apps.** No new entry in `api/package.json` or `web/package.json` (CLAUDE.md "no new dependencies"). Scanners run from Docker images or standalone binaries on a developer machine, or later as CI jobs. Ask Vansh before adding any scanner as an app dependency.
- **Dynamic scans only against staging**, with the owner's written go-ahead for the window, a throttled rate, and a test client. Never against production. No load or denial-of-service testing (out of scope in F15a).
- **No real client data leaves the machine.** Scan reports go in `docs/security/` as text; a finding quotes a file and line, never a token, an email or a message body. Do not upload source or reports to SaaS scanners (SonarCloud, Snyk, public paste services) without Vansh's approval; use self-hosted or local runs.
- Reports and a scan-config folder live in `docs/security/` (new). Raw scanner output that may contain secrets stays out of git (`docs/security/raw/` is git-ignored).
- Each finding gets an id `F15e-NN`, a severity (Critical, High, Medium, Low, Info), file:line or URL, exploit in one or two sentences, fix, owner, and a status (fixed with commit, accepted with reason and date, or false positive with reason).

## S1 · Automated scans
**Person story:** As the team, we can run one command per app and get dependency, secret, code and configuration findings in a known format, so that nothing known-bad ships.

| Check | Tool (free, self-run) | Scope | Blocks release when |
|---|---|---|---|
| Known-vulnerable dependencies | `pnpm audit --prod` and `trivy fs` on `api/` and `web/` lockfiles (OSV as a second opinion) | runtime and build dependencies, transitive | any High or Critical with a fix available; unfixable ones need a written acceptance |
| Secrets in files and git history | `gitleaks detect` over all commits, plus `trivy fs --scanners secret` | whole repo including `docs/`, fixtures and `tmp/` | any live credential (rotate it, then the finding is closed); fixtures and documented dev defaults are allow-listed in a committed `.gitleaks.toml` with a reason each |
| Static code analysis (SAST) | Semgrep OSS with the `p/typescript`, `p/nodejs`, `p/react`, `p/owasp-top-ten`, `p/secrets` rule packs, run with `--metrics=off` (only rules are downloaded, no source is sent); SonarQube Community Build run once in Docker on the machine as an optional second pass (quality gate: no new Blocker or Critical vulnerability or hotspot left unreviewed) | `api/src`, `web/src`, `scripts/` | any High finding not triaged |
| Configuration and IaC | `trivy config` on `api/docker-compose.yml` (Trivy does not meaningfully check Railway JSON, so read `api/railway*.json` and `web/railway.json` by hand against the S4 list); `actionlint` or `zizmor` on `.github/workflows/*` (workflow injection, unpinned actions, token permissions) | repo config | any High |
| Container and base image | Railway builds with Railpack, so there is no Dockerfile in the repo. Build the same image locally (`railpack build` or the Railway CLI image) and run `trivy image` on it; also scan the pinned `postgres:18.7-alpine` used in tests | the image that deploys to production | any Critical or High in the OS layer or runtime with a fix |
| Licence check | `trivy fs --scanners license` | runtime dependencies | any copyleft licence in the shipped bundle that was not accepted |
| Unused and outdated | `pnpm outdated` listed in the report | api, web | info only |
| Lint-level security | Biome already runs; add a repo grep for `dangerouslySetInnerHTML`, `eval(`, `new Function`, `child_process`, `rejectUnauthorized: false`, `Math.random()` used for tokens, `http://` fetches | whole tree | any unexplained hit |

**Deliverable:** `scripts/security-scan.mjs` (small wrapper, no dependencies) that runs the tools that are installed, writes a summary to `docs/security/scan-summary.md` and exits non-zero on a blocking finding. Add the same commands as an opt-in job in `.github/workflows/ci.yml` (manual trigger only while billing is paused). Do not add it to `node scripts/verify.mjs` yet: it needs Docker and is slow. Revisit when CI is back.

## S2 · Dynamic scan of staging and live checks
**Person story:** As the team, we see the running app the way an attacker does, so that header, cookie, TLS and routing mistakes that no unit test catches show up.

- **OWASP ZAP** baseline (passive) scan of the staging web origin, then an authenticated scan as a super admin, a manager and a client user (cookie session recorded from a real login with the emailed code read from the staging mailbox). Targets: the web origin only; the api is internal and is reached through the BFF. Import the OpenAPI-style route list from `routeSpecs` for the api routes if the api host is reachable on staging. Active scan limited to staging, throttled, and with a seeded test client so no real data is touched.
- **TLS and headers:** SSL Labs (or `testssl.sh`) on the staging and production hostnames: TLS 1.2+ only, valid chain, HSTS with `includeSubDomains`, no mixed content; securityheaders.com or `curl -I` check of CSP (nonce), `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on every authenticated response.
- **Cookies:** `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, no session value in URLs or logs.
- **Exposure:** `/.env`, `/.git`, source maps (`*.map`), `/api/health` body (R1-10), stack traces on a forced 500, directory listing, default Next.js and Fastify banners, CORS (the api must send no permissive CORS header), HTTP methods (`TRACE`, `OPTIONS`).
- **Email:** SPF, DKIM and DMARC for the sending domain pass (Resend), and the invite and reset links point only at `APP_URL`.
- **Dependency exposure at runtime:** the api host on production answers only `/health`, `/webhooks/*`, `/forms/:key` and `/oauth/:platform/callback` to the public (the last two are public by design, ARCHITECTURE §7); every other route returns 404 without `x-internal-token`.

## S3 · Manual review of everything after Release 1
Checklist per area. Each line is a finding or a tick with the test or file that proves it. Use the Release 1 audit method (read the source, then confirm with a request).

1. **Authentication and sessions (re-check, not new):** status of every R1 finding R1-01 to R1-10 (fixed, with the test moved out of `security-poc/`, or accepted). Remember-this-device cookie (`F1c-remember-device`): scope, expiry, revocation on password reset, binding to user agent or not, theft impact. Session fixation after code verify. Logout on all devices.
2. **Authorisation and tenant isolation:** extend the `r1-route-isolation` sweep to every route added since (hub, OAuth, integrations, stages, tasks, automation, conversion settings, reports, events, notifications, forms, WhatsApp inbox). Every Server Action and BFF route tried as: no session, pending 2FA, client of A against B, client of A against A's staff-only data, manager, super admin. IDOR on every `:id` path, mass assignment on every PATCH and PUT body (Zod `.strict()` check), and the client projection check on every new client-visible response (inbox, tasks, reports, events).
3. **Webhooks and connectors:** for Meta, Google, TikTok, LinkedIn, Snapchat and the website form: signature verified before storage, constant-time compare, raw-body bytes used, replay and duplicate id handled, oversized payload rejected, rate limit per key, no PII in logs. Website form: key is public by design, so check honeypot bypass, per-key and per-IP limits, field length caps, CORS and `Origin` behaviour, and that a form key cannot read anything.
4. **OAuth and third-party tokens:** `state` is random, bound to the session and single use; `redirect_uri` fixed; PKCE where the platform supports it; tokens only AES-256-GCM sealed with the AAD described in ARCHITECTURE §8; `TOKEN_ENC_KEY` rotation tested (`TOKEN_ENC_KEYS_OLD`); no token in logs, `error_log`, audit meta, event payloads or the change feed; Disconnect revokes at the platform where it can and deletes the stored row; a client cannot see another client's token or `account_ref`.
5. **Outbound requests (SSRF):** every `fetch` to a URL that any person or platform payload can influence (Graph and platform media URLs, LinkedIn and Snapchat paging links, CSV or form-supplied URLs) is pinned to an allow-listed host, over HTTPS, with a timeout and a response size cap; no redirect to private ranges or the Railway internal network.
6. **Input and file handling:** CSV import (size cap, row cap, encoding, formula injection on re-export R1-05, header duplication, memory use in the worker), phone and email parsing, free-text fields rendered as text only (grep `dangerouslySetInnerHTML`), WhatsApp message bodies rendered safely in the inbox (no HTML, no link `javascript:`), emoji and RTL override characters in names (spoofing in the UI and in CSV).
7. **Injection:** every raw `sql` fragment in `api/src` uses bind parameters (grep `sql.raw`, string concatenation into queries, `ORDER BY` built from user input); filter and sort parameters are allow-listed.
8. **Worker and queue:** jobs accept only ids, not tenant data, and re-load under `withSystem(projectId)`; a poisoned job cannot cross projects; retry storms are capped; alert emails cannot be abused to send arbitrary text.
9. **Business logic abuse:** invite flooding (R1-09), reset and code flooding, conversion outbox replays (a client re-marking the same lead many times must not send many conversions), automation rule loops (a rule that triggers itself), assign loops, deleting or disabling the last super admin, a manager disabling a super admin.
10. **Identity abuse:** account enumeration on sign-in, reset and invite (same response and timing for known and unknown emails), session idle and absolute timeout, session revocation after a password change, remember-device expiry.
11. **Supply chain:** lockfiles committed and frozen in Railway builds, no unreviewed install scripts (`onlyBuiltDependencies`), no unpinned `npx` in scripts, actions pinned to a version.
12. **Personal data rights:** the deletion and export promised in the privacy policy work end to end (data deletion URL, a client's leads and WhatsApp messages); record the decision on encryption at rest for message bodies (Railway volume encryption).
13. **Privacy and logging:** grep recent logs from staging for emails, phone numbers, tokens and message bodies; `error_log` and alert emails redact; the data deletion URL and the legal pages (`privacy`, `terms`) match what is stored and where (app in the Netherlands, database in the US, see `legal:` commits).
14. **Frontend:** CSP has no `unsafe-inline` or `unsafe-eval` for scripts, no third-party scripts that are not needed, `target="_blank"` has `rel="noopener noreferrer"`, `localStorage` holds no tokens, error boundaries do not print server errors, open redirect on `next`, `returnTo` and OAuth return paths, clickjacking, and the language and locale switch cannot be abused to render untrusted paths.

## S4 · Production-readiness checklist
Write the final list into `docs/security/production-readiness.md` and tick each line against staging, then repeat the environment lines on production (read-only: Railway dashboard and a `curl`, no database migration from a laptop).

**Secrets and config**
- [ ] Every secret is a Railway variable, none in git (S1 confirms), `.env*` only as examples.
- [ ] Production secrets differ from staging for `INTERNAL_API_TOKEN`, `TOKEN_ENC_KEY`, session and webhook secrets, `DATABASE_URL`, Resend, Meta, Google, TikTok, LinkedIn, Snapchat.
- [ ] `INTERNAL_API_TOKEN` is at least 32 random bytes and is known only to web and api; a rotation was rehearsed once.
- [ ] `TOKEN_ENC_KEY` is set on api and worker in production, backed up in the password manager, and the sealed-token round trip works after a restart.
- [ ] `APP_ENV=production`, `NODE_ENV=production`, no debug flags, no test endpoints, no seed or demo data loaded, `is_test` leads excluded.
- [ ] `lib/env.ts` fails fast on any missing or weak value; a deliberately wrong value stops boot.
- [ ] Meta and Google apps: App Secret not shared, redirect URIs exact, webhook verify token random, test users removed from production apps.

**Database**
- [ ] App connects as a non-superuser role without `BYPASSRLS`; migrations run through the pre-deploy step, never from a laptop.
- [ ] RLS is forced on every tenant table (`structure.test.ts` green against the production schema version).
- [ ] Postgres is reachable only inside Railway's private network, or the public proxy is disabled; TLS to the database is on. (The database is in us-east; the legal pages state it.)
- [ ] Automatic backups on, restore drill done (F15.6), backup retention and who can restore written down.
- [ ] `audit_log` is insert-only for the app role (prove it with a test as the real role; not yet checked).

**Network and platform**
- [ ] Only the web service has a public domain for people; the api public domain serves only `/health` and `/webhooks/*` (or is private with a separate webhook ingress); the worker has no public domain.
- [ ] HTTP redirects to HTTPS; HSTS set; `www` and apex both handled; no staging hostname indexed (`noindex` plus auth).
- [ ] Rate limits are on for login, code, reset, invite, forms, webhooks and exports, and use the real client IP (last `X-Forwarded-For` hop behind Railway's proxy; re-test R1-02).
- [ ] Health checks do not leak commit, env or integration names publicly.
- [ ] Resource limits (memory, request body size) are set so one request cannot take the process down; the 32 MiB scrypt path is rate-limited (R1-01).

**People and access**
- [ ] Railway, GitHub, Resend, Meta, Google and domain registrar accounts: 2FA on, named owners, no shared logins, the departing-developer offboarding list written.
- [ ] GitHub: branch protection on `main` (no direct push, no force-push), secret scanning and push protection on, Dependabot or Renovate alerts on, Actions permissions least-privilege (`contents: read`), actions pinned to a version.
- [ ] At least two super admins exist; the break-glass procedure is in the runbook.
- [ ] Alert inbox receives a test alert; on-call owner named for the first two weeks after go-live.

**Monitoring and response**
- [ ] `error_log` and the alert email work in production (send one test).
- [ ] An incident checklist exists in `docs/HANDOVER.md`: revoke sessions, rotate secrets, disable a client user, disconnect an integration, who to tell and in what time frame.
- [ ] A short dependency-update routine is written (monthly `pnpm audit` plus scan summary).

## S5 · Triage, fixes and sign-off
- Triage meeting (30 minutes, both devs, Vansh optional): assign each finding an owner. Critical and High are fixed before F15d starts. Medium fixed or accepted with a date. Low and Info logged in the report only.
- Each fix is its own commit `F15e: <what>` with a regression test next to the code (or moved from `security-poc/` to `api/tests/http`, `api/tests/rls`, `web/src/lib/*.test.ts` as the R1 table lists). Scan baselines are committed so a re-run shows only new findings.
- Re-run S1 after the fixes; the scan summary in the report is the final one.
- **Report:** `docs/security/audit-report.md` with the scope, tools and versions, date, summary table (counts by severity), every finding with status, accepted risks with an owner and a review date, and the signed readiness checklist. Updated `docs/UAT-CHECKLIST.md` row for F15e.
- **Sign-off:** both devs tick the readiness list; Vansh accepts any risk left open. A one-page version (no code, no paths) can go to SHARKX as part of handover.

## Acceptance criteria
- [ ] Automated scans (dependencies, secrets in files and history, SAST, configuration, container image, licences) run for `api/` and `web/`, results triaged, with no Critical or High finding left open: each is fixed, or accepted in writing by Vansh with a reason and a date (S5).
- [ ] Staging dynamic scan (passive and authenticated) done; TLS, header, cookie and exposure checks pass or have an accepted exception.
- [ ] Manual review of all surfaces added after Release 1 done, including every R1 finding re-verified.
- [ ] Production-readiness checklist completed on staging and the environment lines confirmed on production.
- [ ] Report `docs/security/audit-report.md` written; fixes have regression tests; accepted risks are named and dated.
- [ ] Gates: `node scripts/verify.mjs --all` passes after the fixes; F15a isolation suite still green.

## Data model / API / job changes
None planned. Fixes may touch any module; changes to another dev's module go in their own commit and are announced first (CLAUDE.md). A fix that needs a contract change goes in its own `contracts:` commit.

## Files touched
- New: `docs/security/` (report, scan summary, readiness checklist, `.gitleaks.toml`, Semgrep and Trivy ignore files with reasons), `scripts/security-scan.mjs`.
- Edited: `.github/workflows/ci.yml` (opt-in scan job, manual trigger), `.gitignore` (`docs/security/raw/`), `docs/HANDOVER.md` (incident checklist, update routine), `docs/UAT-CHECKLIST.md`.
- Fixes: wherever a finding points.

## Dependencies
F15f (coverage at 90%, so fixes land on tested code), F15a (isolation suite is the regression base), F9b (every connector exists), F15c staging (S2 needs a running staging with seed data; now recorded in ORDER and `plan-data.js`); F9b includes the Snapchat receiver `POST /webhooks/snapchat`. Runs in parallel with F15b and F15g (shared rate-limit findings: one ticket per issue); F15d must not start before the report is signed.

## Edge cases
- Platform access still missing for a connector: review it against its fixtures and the platform docs, and mark it "reviewed on fixtures, live check at UAT".
- A scanner finding is in a dev-only dependency: record it, do not block, still note it.
- A leaked secret is found in history: rotate first. Do not rewrite history: CLAUDE.md forbids force-push on `master` and `main`, so the rotated secret stays in history and the finding closes as "rotated". Any other approach needs Vansh to change that rule first.
- Scanner needs Docker and the machine has none: use the standalone binary, or defer the container scan to the first CI run and note it.

## Out of scope
Paid third-party penetration test, bug bounty, load and denial-of-service testing, SOC 2 or ISO 27001 work, WAF or CDN setup, TOTP (a PRD Extra), data-retention tooling (PRD Cut). New features found missing here become Extras or bugs, not scope.

## Test plan
- Scan wrapper runs end to end on a clean checkout and on a deliberately seeded fake secret (it must fail), then the fake is removed.
- Each fixed finding has a test that fails on the old code and passes on the new.
- The F15a suite, `r1-route-isolation` and `node scripts/verify.mjs --all` pass at the end.
