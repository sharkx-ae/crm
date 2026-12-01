# Release 1 security audit

Report only. No product fixes in this pass. Date: 26 Nov 2026. Scope is the Release 1 surface in `docs/specs/ORDER.md`: sign-in with an emailed code, invites, password reset, clients and projects, team and client users, the client dashboard, `ingestLead`, Leads and Contacts (including CSV export), and Overview.

The built-in security review ran first, then every check below was repeated against the source. Two of its medium items are not filed: the 6-digit code matches ARCHITECTURE §6 (10 minutes, 5 tries, resend capped at 3 per 10 minutes), and `project_members` has no current path that inserts a staff user (see Residuals).

Proofs that the safe behaviour is missing live in `api/tests/security-poc/` and `web/security-poc/`. They are excluded from `pnpm test` and fail on this tree. The cross-tenant sweep is `api/tests/http/r1-route-isolation.test.ts`; that one passes and is part of the api suite. Nothing was pushed.

## Summary

Tenant isolation holds on all 29 registered api routes. A client of project A gets 404 for project B (same body as an unknown id) and 403 for staff-only actions on its own project, with no row ids from B. Client responses used in this release (leads list, lead detail, export, overview) stay inside the client allowlist.

Two issues are worth fixing before release. Password reset and invite accept run a 32 MiB scrypt hash before they check the token, and there is no rate limit on those routes, so an anonymous caller can burn API memory through the public site. Separately, once `INTERNAL_API_TOKEN` is known, `x-client-ip` is whatever the caller sends, so the login limit (5 failures per email per IP per 15 minutes) can be reset by rotating that header. The website's own IP logic does not have this bug; it only matters on the public API.

The rest are low: a staff-id oracle on user status, a password oracle when code sending is exhausted, an incomplete CSV formula guard, `Sec-Fetch-Site: none` allowed on the export GET, `createProject` not re-checking `can()`, client `UPDATE` of every lead column at the database, no rate limit on invites, and a public health body that includes the commit and environment.

`pnpm audit --prod` in `api/` and `web/` reported no known vulnerabilities.

## Findings

| ID | Severity | Area | File:line | Exploit | Fix | Effort |
|---|---|---|---|---|---|---|
| R1-01 | High | Auth | `api/src/modules/auth/service.ts:276`, `api/src/modules/auth/users.ts:277` | Anyone can POST a 12+ character password and a random 43-character token to `POST /auth/reset/confirm` or `POST /auth/invite/accept` (the public Server Actions call these). `hashNewPassword` runs first (scrypt N=2^15, r=8, p=1, 32 MiB). The token lookup then returns 404. Parallel calls pin API memory. Proof: `api/tests/security-poc/r1-findings.test.ts` records the hash call, then the 404. | Resolve the token (sha256 lookup) before hashing. Hash only after it is valid. Add a per-IP limit on both routes. | Small |
| R1-02 | High | Auth | `api/src/lib/http/plugin.ts:88-89` | Needs `INTERNAL_API_TOKEN`. The api is on a public domain (`docs/ENVIRONMENTS.md` networking step: public for webhooks, and the same process serves internal routes). After the token matches, any `x-client-ip` is stored and used as the login bucket. Five wrong passwords from `203.0.113.1` return 401; the sixth from `203.0.113.2` returns 401 again, not 429. Proof: the same poc file, "five failures on one IP". The BFF itself uses the last `X-Forwarded-For` hop (`web/src/lib/security.ts:18-26`) and is not spoofable this way. | Count login failures per email, not only per email+IP, so a new forwarded address does not reset the account. Keep the IP cap as a second limit. | Small |
| R1-03 | Low | Authz | `api/src/modules/auth/routes.ts:233`, `api/src/modules/auth/users.ts:209-210` | A manager `POST /users/:id/status` with `{status:"disabled"}`. The route only requires `clientuser.manage`. A real manager id returns 403 (`user.manage` fails in the service). A random UUID returns 404. That distinguishes staff ids. Proof: poc file, known id 403 vs `99999999-9999-4999-8999-999999999999` 404. A client is 403 for every id and learns nothing (the gate runs before the lookup). | If the caller may not manage that person, return 404 with the same body as a missing id. | Small |
| R1-04 | Low | Auth | `api/src/modules/auth/service.ts:112-128` | Code send is 3 per user per 10 minutes and is only counted after a correct password. Once that cap is hit, a wrong password on a fresh IP returns 401 and the right password returns 429. The attacker learns the password and can sign in when the window ends. Proof: poc file, three successful sign-ins, then 401 vs 429. | When the code-send cap is already exhausted, answer 401, the same as a bad password. Do not take the success path only to return 429. | Small |
| R1-05 | Low | Input | `web/src/lib/csv.ts:3` | `csvField` prefixes `= + - @` tab and CR. A lead name or campaign of `\|cmd` is written unchanged. A staff user who opens the export in Excel can hit a formula. Proof: `web/security-poc/r1-findings.test.ts` expects a leading quote and receives `\|cmd`. The same regex misses a fullwidth equals (`U+FF1D`). | Treat `\|` and a leading fullwidth equals like the other formula characters. Keep the E.164 exception. | Small |
| R1-06 | Low | BFF | `web/src/lib/security.ts:51`, `web/src/app/api/export/[kind]/route.ts:44` | `isSameOrigin` allows `Sec-Fetch-Site: none`. A signed-in browser that opens the export URL as a top-level navigation (typed URL, bookmark, some mail clients) downloads that user's CSV. `cross-site` is rejected, so a page on another site cannot read the body. The file stays on the victim's machine; the export is still audited. Proof: poc file, `none` is treated as same-origin. | For this GET, accept only `same-origin`, or change export to POST. | Small |
| R1-07 | Low | Authz | `api/src/modules/projects/create.ts:59` | `createProject` never calls `can()`. The route does (`project.create`, super admin only): a client `POST /projects` is 403 and inserts nothing (`r1-route-isolation.test.ts`). Calling the function as a manager returns `{projectId}` and invites the first user. Proof: poc file, the promise resolves with a project id. | Call `can(session, 'project.create')` at the top of `createProject` and throw `FORBIDDEN`. | Small |
| R1-08 | Low | Tenant | `api/src/db/migrations/0002_roles_rls.sql:93` | `leads` is registered `client_access = 'write'`, so a client database role may `UPDATE` every column, not only status. No current route does that (`markLead` writes as `withSystem` after a scoped read). Proof: poc file, `withTenant` as the client of A updates `owner_id` and `is_test` and the row comes back. | Grant the client role update of `status`, `status_seq`, and `reason` only, or reject other column changes in a trigger. | Medium |
| R1-09 | Low | Auth | `api/src/modules/auth/users.ts:71` | `inviteUserTx` checks `can()` and sends mail, and never calls `hit()`. A manager (or a stolen manager session) can `POST /users/invite` in a loop. Each new address gets an invite email. There is no 429. | Rate-limit invites per actor (and per target email) with the existing `rate_limits` helper. | Small |
| R1-10 | Low | BFF | `api/src/routes/health.ts:21-37`, `web/src/app/api/health/route.ts:9-33` | `GET /health` and `GET /api/health` are public and unrated. Each api call checks the database and the queue. The JSON includes `version`, `commit` (7 hex chars), and `appEnv`. | Rate-limit the public check. Keep commit and `appEnv` off the public body. | Small |

## Checks that passed

### 1. Tenant isolation

- Application code reaches Postgres only through `withTenant` / `withSystem`. `api/tests/rls/no-raw-pool.test.ts` fails if `getPool`, `getDb`, or `pg` appear outside `api/src/db/` and `api/src/lib/tenant/`. No `BYPASSRLS` in the migrations.
- `app_secure_tenant_table` enables and forces RLS. `api/tests/rls/structure.test.ts` checks the registry. `api/tests/rls/isolation.test.ts` checks cross-client reads and writes.
- `api/tests/http/r1-route-isolation.test.ts` (11 tests, passed) signs in a client of A and requests every key in `routeSpecs` (29 routes). Foreign project B is 404 with `{error:{code:"NOT_FOUND"}}`, the same body as an unknown id, and the body does not contain B's lead or contact id. Staff-only actions on A's own project are 403. Leads list, lead detail, export, and overview for A are `view: "client"` and pass `expectClientSafe`. Export rows have no `ownerName`. Marking, exporting, assigning, and saving a form mapping for B do not change B's rows.
- Routes and the result for a client of A:

| Route | Own project | Project B |
|---|---|---|
| `GET /health` | public, no project ids | public, no project ids |
| `GET /me`, `PATCH /me`, `GET /projects/options` | only A's id | — |
| `GET /projects/:id` | 200 | 404 |
| `GET /projects`, `POST /projects` | 403, no insert | — |
| `PATCH /projects/:id/settings` | 403 | 404, timezone unchanged |
| `GET /users?kind=client`, `POST /users/invite` (client) | 403 | 404 |
| `GET /users?kind=manager`, `POST /users/invite` (manager) | 403 | — |
| `POST /users/:id/status` | 403, B's user stays `active` (gate runs before the id is read) | 403, same reason |
| `GET /leads`, `GET /leads/:id`, `POST /leads/:id/status` | 200 client-safe | 404, including B's lead id paired with A's project id |
| `POST /leads/export` | 200, no `ownerName` | 404 |
| `POST /leads/:id/assign` | 403 | 404 |
| `PUT /lead-forms/:id/mapping` | — | 404 for B's form with either project id; mapping unchanged |
| `GET /contacts`, `GET /contacts/:id` | 403 | 404. B's contact id with A's project id is 403, same body as a random id |
| `GET /reports/overview` | 200 client-safe | 404 |
| `GET /audit` | 403 | — |
| Auth routes (`/auth/login`, code, logout, reset, invite inspect/accept) | no project B data | — |

- `GET /api/events` is not built (F14a, Release 3). Nothing serves `change_feed` over HTTP.
- `api/tests/http/negative.test.ts` requests every non-public route with a missing token, a wrong token, and a session token and no internal token. Each is 404, and each non-public response is `cache-control: no-store`.

### 2. Authorisation

- `defineRoute` refuses a session route with no `can()` action and a mutating route with no `audit` declaration (`api/src/lib/http/route.ts:115-123`). `pending_2fa` on a session route is 401 with `{stage:"pending_2fa"}` before the body is trusted for authorisation; `negative.test.ts` checks every session route.
- `can()` is the CONTRACTS §1 table (`api/src/contracts/session.ts:18-58`). `pending_2fa` is always false. A client is false unless `projectId` is one of `projectIds`. Foreign client access is 404, not 403 (`route.ts:167-172`).
- Lead, contact, export, assign, and overview services call `assertCan` again. `inviteUserTx`, `listUsers`, and `setUserStatus` do too. `createProject` does not (R1-07). `projectsHome`, `saveFormMapping`, and `listAudit` rely on the route plus RLS; a client who reached them would still only see its own rows (or, for audit, none).
- Client `POST /users/:id/status` does not oracle (R1-03 is staff-only).

### 3. Client-safe projections

- `clientLeadRow` is `.strict()` and `toClientLead` copies the allowlist field by field (`api/src/modules/leads/projection.ts:108-121`). The route then parses the response, so extra keys are dropped.
- The isolation test's client bodies for leads, lead detail, export, and overview do not contain `ownerId`, `ownerName`, `stage`, `notes`, `events`, `timeline`, `tasks`, `isTest`, `owners`, or `whatsappState`.
- Mapped "notes" answers are stored on `notes` (`client_access` none), not in `leads.answers` (`api/src/modules/leads/mapping.ts:34-35`, `ingest.ts:230`). Unmapped answers stay on the lead and are part of the client allowlist on purpose.
- Export audit meta is `rows`, `tab`, `source`, `owner`, and `search: boolean`. The search string is not stored (`api/src/modules/leads/export.ts:49-55`).

### 4. Auth

- Cookie: `httpOnly`, `secure` except `APP_ENV=local`, `sameSite: 'lax'`, `path: '/'`, `maxAge` from the api expiry (`web/src/lib/session.ts:53-61`). Production name is `__Host-sharkx_session` (`web/src/lib/security.ts:8-9`).
- Pending session 15 minutes, active idle 12 hours sliding at most every 5 minutes, absolute 7 days (`api/src/modules/auth/sessions.ts:13-16`, `74-82`). Login revokes the forwarded session token (`service.ts:116`). Code verify revokes the pending row and inserts a new active token (`service.ts:151-152`). Logout deletes the session row (`service.ts:202`). Reset revokes every session (`service.ts:285`).
- `(app)/layout.tsx` calls `requireSession()`, which sends `pending_2fa` to `/code`. Export requires `stage === 'active'`.
- Email code: `randomInt(0, 1_000_000)`, stored as sha256 of `sessionId:code`, 10 minutes, 5 attempts, row lock (`tokens.ts:80-151`). Verify is bound to the pending session. This matches the spec; it is not filed.
- Invite and reset tokens: 32 random bytes, only sha256 stored, single live row per user and kind, consume under `FOR UPDATE` (`tokens.ts:21-62`). `tokens.test.ts` covers reuse, expiry, and the wrong kind.
- Unknown-user login verifies a dummy scrypt hash (`service.ts:84`). Reset answers `{ok:true}` for every email and sends mail after the response (`service.ts:228-230`, `routes.ts:121-144`).
- Password: at least 12 characters, a letter and a digit (`api/src/contracts/common.ts:58-63`). Hash is scrypt as above, per-user salt. Parameters that would exceed 64 MiB are rejected (`api/src/lib/crypto/index.ts:51-52`).
- Limits that exist: login 5/15 min per email+IP, code send 3/10 min per user, reset 3/hour per email (`api/src/lib/rate-limit/index.ts:10-18`). Keys are sha256, so the table has no email or IP. Gaps: R1-01 (no limit on confirm/accept), R1-02 (IP is caller-chosen once the internal token is known), R1-09 (invite).

### 5. BFF

- Wrong or missing `x-internal-token` is 404 on every non-public route (`negative.test.ts`). `x-client-ip` is copied only after that check (`plugin.ts:87-89`). The value is then trusted completely (R1-02).
- Server Actions go through `defineAction`. `next.config.ts` does not widen `serverActions.allowedOrigins`. Cookie is `SameSite=Lax`. Export calls `assertSameOrigin` (R1-06 for `none`).
- Login reads only `reset` from the query (`web/src/app/[locale]/(auth)/login/page.tsx`). The proxy drops the query string when it sends someone to login (`web/src/proxy.ts:19`). `landingPath` builds a fixed locale path from the session (`web/src/lib/session.ts:20-25`). Reset and invite redirects interpolate a 43-character token, which cannot carry `//` or `..`.
- CSP with a per-request nonce and `frame-ancestors 'none'` (`security.ts:30-42`, set in `proxy.ts`). `next.config.ts` adds HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`. Auth pages set `Referrer-Policy: no-referrer` (`proxy.ts:33-36`).
- No `use cache`, `unstable_cache`, or `cache: 'force-cache'`. `getSession` uses React `cache()` for one request only (`session.ts:28-31`). BFF fetches use `cache: 'no-store'` (`web/src/lib/api/client.ts:19`, `56`). Api responses other than public routes set `no-store` (`plugin.ts:97`). Export and both health routes set `no-store`. Document responses do not set `Cache-Control` themselves; pages under `(app)` call `requireSession()` (cookies), so Next renders them dynamically. An explicit `private, no-store` on HTML is still worth adding. Not filed as an exploit.

### 6. Input handling

- Zod runs in `defineRoute` (body, query, params, response) and in `defineAction`. Validation errors return paths and issue codes, not values (`route.ts:90-94`, `action.ts:49-55`).
- `home.ts` and `overview.ts` pass project ids and timestamps as `sql` bind parameters, including the window CTEs. The clients-home search is applied in memory after the query (`home.ts:66-70`).
- `likePattern` escapes `\`, `%`, and `_` (`filters.ts:20`). Phone search keeps digits only (`filters.ts:26-29`). `list.test.ts` covers the escape.
- CSV: cap 10,000 (`export.ts:19`, `38-39`), client rows omit the owner (`projection.ts` `projectLeadExport`), audit meta as above. Formula guard is incomplete (R1-05).
- `ingestLead` parses `ingestLeadInput`, locks the project row, and returns the existing lead on `(projectId, source, externalId)` and on an earlier merge (`ingest.ts:35-98`). There is no public ingest route.

### 7. Secrets and logs

- Request logs are method, route, status, duration, and user id. The URL is cut at `?` (`plugin.ts:41-44`, `101-110`). Unexpected errors log `errorName` only (`plugin.ts:131-134`). `reportError` redacts emails, phones, and long token-like strings and drops keys containing password, token, secret, phone, email, or hash (`api/src/lib/log/redact.ts`).
- Invite, reset, and code mail are not queued. Reset delivery failures log the error name only (`routes.ts:136-140`).
- No AES-256-GCM implementation is in the tree yet (`sealToken` is specified in `docs/specs/F3a-technical-plan.md`, not built). No Release 1 route writes `integration_tokens`. `TOKEN_ENC_KEY` is optional. Land the seal before F3a stores a real token.
- `git ls-files '*.env*'` is only the four `*.env.example` files. `git log -S` for `sk_live_`, `AKIA`, `BEGIN PRIVATE`, `BEGIN OPENSSH`, `xoxb-`, and `RESEND_API_KEY=re_` is empty across all commits. `.gitignore` ignores `.env*` except the examples. The examples contain the local Docker URL `postgres://sharkx:sharkx@localhost:5433/sharkx`, which is the documented dev default, not a deployed secret.

### 8. Audit trail

- `audit_log` grants are `SELECT, INSERT` only (`0002_roles_rls.sql:182`). No `UPDATE` or `DELETE` policy. `audit()` only inserts, and it redacts meta (`api/src/modules/audit/service.ts:34-48`).
- Mutating routes declare `audit: 'one' | 'none' | {count}`. In tests the handler must write that many rows (`route.ts:184-189`). Create-client declares `{count: 2}` (project.created and user.invited).
- `POST /auth/code/send` and `POST /auth/reset/request` declare `audit: 'none'`. A real reset request for an existing user still writes `auth.reset_requested` inside the service. A resend writes no audit row, by design, so the code is not stored. Not filed.

### 9. Dependencies

`pnpm audit --prod` on 26 Nov 2026: no known vulnerabilities in `api/` or `web/`.

Api runtime: `fastify@5.12.8`, `drizzle-orm@0.45.4`, `pg@8.23.1`, `pg-boss@12.38.2`, `zod@4.6.7`, `libphonenumber-js@1.13.17`. Web runtime: `next@16.4.6`, `react@19.3.1`, `react-dom@19.3.1`, `next-intl@4.15.1`, `radix-ui@1.8.1`, `zod@4.6.7`. `scripts/verify.mjs` does not run `pnpm audit` (GitHub CI is paused). Worth adding once CI is back; nothing to patch today.

## Residuals (not filed)

- **`project_members` does not check `users.role = 'client'`** (`api/src/lib/tenant/schema.ts:20-21`). `resolveSession` loads every membership (`sessions.ts:69-72`). Inserts today are only for `kind: 'client'` (`users.ts:120`) and the seed. A staff row would have to be written by a later bug or by SQL.
- **Proxy gate is cookie presence** (`web/src/proxy.ts:16-20`). The app layout and each page call `requireSession()` / `guardRoute`, which hit the api. A new route group that skipped both would render before the api said no.
- **BFF `defineAction`** treats every failed client `can()` that carries a project id as `NOT_FOUND`, including a staff-only action on the client's own project (`web/src/lib/action.ts:67-69`). The api returns 403 in that case. Neither path returns data.
- **6-digit email code.** 5 guesses per code, 15 if the attacker also burns the resend cap, against 1,000,000 values, and only with the pending cookie. Left as specified.

## Proofs and regression tests

Already in the suite, and passing:

- `api/tests/http/r1-route-isolation.test.ts` — client of A against all 29 routes.
- Existing: `api/tests/http/negative.test.ts`, `api/tests/http/client-isolation.test.ts`, `api/tests/rls/isolation.test.ts`, `api/tests/rls/no-raw-pool.test.ts`, `api/tests/rls/structure.test.ts`.

Failing on purpose (do not add to `pnpm test` until the fix). Excluded by `api/vitest.config.ts` (`tests/security-poc/**`). Web's default include is `src/**`, so `web/security-poc/` is already outside it.

```text
cd api && node --env-file-if-exists=.env.local node_modules/vitest/vitest.mjs run --config vitest.poc.config.ts
cd web && pnpm exec vitest run --config vitest.poc.config.ts
```

Run on 26 Nov 2026: api 7 failed / 7, web 2 failed / 2. Each failure is the assertion that the safe behaviour holds.

After the fixes, move them as follows:

| Proof | Lands in | Covers |
|---|---|---|
| Hash-before-token (reset and accept) | `api/tests/http` | R1-01 |
| Login `x-client-ip` rotation | `api/tests/http` | R1-02 |
| Manager status 403 vs 404 | `api/tests/http` | R1-03 |
| Code-send 429 vs 401 | `api/tests/http` | R1-04 |
| `createProject` as a manager | `api/tests/http` | R1-07 |
| Client `UPDATE` of `owner_id` / `is_test` | `api/tests/rls` | R1-08 |
| `csvField('\|cmd')` and `Sec-Fetch-Site: none` | `web/src/lib/*.test.ts` | R1-05, R1-06 |

Also add, when those fixes exist: a per-actor invite limit (R1-09), and a health test that the public body has no `commit` or `appEnv` (R1-10).
