# F15g · Optimization & Production-Practice Prompt Runbook

Reference report: `docs/optimization/optimization-report.md`  
Rules: `CLAUDE.md` (no new dependencies without asking, no caching of tenant data, RLS via `withTenant`/`withSystem`, `node scripts/verify.mjs` before every push, single migration lane for schema changes).

Each phase below has two copy-paste prompts:
1. **Build Prompt** — executes the phase cleanly with tests and verification.
2. **Review Prompt** — runs an independent, adversarial review of what was built before committing/pushing.

---

## Phase 1 · P0 Availability, Pool Safety, Graceful Shutdown & Observability (`api/`)

Covers: `F15g-01`, `F15g-02`, `F15g-03`, `F15g-06`, `F15g-07`, `F15g-08`, `F15g-24`

### Phase 1 — Build Prompt

```text
Execute Phase 1 of the F15g optimization review (`docs/optimization/optimization-report.md`). Read `CLAUDE.md` first and obey all project rules (no new dependencies, no tenant caching, explicit `.ts` relative imports, Biome formatting).

Implement the following fixes in `api/`:
1. **F15g-03 (`GET /health` O(1))**: In `api/src/routes/health.ts` and `api/src/modules/integrations/hub/health-check.ts`, remove the N+1 per-project transaction loop (`integrationStates`) and full-table `max(received_at)` scan (`latestWebhookAt`) from the public unthrottled `/health` hot path (keep `/health` O(1) using `pingDb()` + `queueHealth()` or a lightweight cached/aggregated summary, and set `cache-control: no-store` on `/health`).
2. **F15g-06 (Pool safety & budget)**:
   - In `api/src/db/index.ts`, attach `pool.on('error', ...)` so idle Postgres disconnects never crash the process; make `DB_POOL_MAX` and `BOSS_POOL_MAX` env-configurable in `api/src/lib/env.ts` (safe defaults within Railway's connection budget); set `statement_timeout` and `idle_in_transaction_session_timeout` on pool connections; clear timers in `finally` inside `pingDb()` and `api/src/lib/queue/index.ts` `queueHealth()`.
   - In `api/src/lib/queue/index.ts` and `api/src/worker/index.ts`, inject/reuse the worker's already-started `PgBoss` instance so `worker` does not spawn a second `PgBoss` producer pool when jobs call `enqueue()`.
3. **F15g-07 (Graceful shutdown)**: Export `closePool()` from `api/src/db/index.ts`. In `api/src/server.ts` and `api/src/worker/index.ts`, add an idempotent `stopping` guard, `uncaughtException`/`unhandledRejection` JSON logging, a bounded shutdown timeout (`boss.stop({ graceful: true, timeout: 20_000 })`), and drain `stopQueue()` + `closePool()` before exiting.
4. **F15g-08 (Worker logger levels)**: In `api/src/worker/registry.ts:80-85`, fix the logger wrapper so `warn` forwards to `log.warn` and `error` forwards to `log.error` instead of downgrading everything to `log.info`. Pass `env.LOG_LEVEL` instead of hardcoded `'info'` in worker job loggers.
5. **F15g-24 (Migration & logging hygiene)**: In `api/src/db/migrator.ts`, wrap `migrate()` with a Postgres session advisory lock and `SET lock_timeout = '10s'`. In `api/src/lib/http/plugin.ts`, add Pino `redact` paths for tokens/secrets/passwords/emails/phones/headers, and log `200` responses for `/health`, `/events`, and `/inbox/summary` at `debug` level.
6. **Tests for F15g-01 & F15g-02 + Phase 1**: Add/update unit tests covering `bodyLimit` (256 KiB default vs CSV 5 MiB override), `/health` O(1) behavior, `pool.on('error')` + `closePool()`, worker logger level forwarding, and `migrator` lock timeout.

Run `pnpm typecheck`, `pnpm lint`, and `pnpm test` in `api/` (or `node scripts/verify.mjs` if Postgres is running). Summarize every file changed and test result.
```

### Phase 1 — Review Prompt

```text
Perform an independent, adversarial code review of the Phase 1 F15g changes (`git diff` across `api/src/db/`, `api/src/lib/`, `api/src/routes/health.ts`, `api/src/server.ts`, `api/src/worker/`, and `api/src/modules/integrations/hub/health-check.ts`).

Check strictly for:
1. **Regressions & contract compatibility:** Does `GET /health` still match the Zod schema expected by `web/src/app/api/health/route.ts` and `api/tests/health.test.ts`? Does the `256 KiB` default `bodyLimit` break any non-CSV, non-webhook route?
2. **Connection pool & shutdown correctness:** Are all timers cleared? Does `worker` truly share one `PgBoss` instance without double-stopping it on `SIGTERM`? Could `statement_timeout` break long legitimate worker jobs (`wa.history.sync`, `csv.import`, `maintenance`)?
3. **Migration lock safety:** Is the advisory lock always released in `finally` on error? Is `lock_timeout` safe for all existing migrations?
4. **Security & PII:** Do Pino `redact` paths cover all sensitive headers/fields without breaking structured request logs (`requestId`, `statusCode`, `durationMs`)? Are any PII fields logged in `uncaughtException`/`unhandledRejection` or `pool.on('error')`?
5. **Project rules:** No new dependencies, no tenant caching, Biome clean, tests actually assert the fixed behaviors (not tautological).

List findings by severity (Critical / High / Medium / Low) with exact `file:line`, and state clearly: **Approve** or **Changes Required**.
```

---

## Phase 2 · P0/P1 Transactions, Locks, Rate Limits & Worker Reliability (`api/`)

Covers: `F15g-04`, `F15g-05`, `F15g-09`, `F15g-10`, `F15g-14`, `F15g-15`

### Phase 2 — Build Prompt

```text
Execute Phase 2 of the F15g optimization review (`docs/optimization/optimization-report.md`). Read `CLAUDE.md` first and obey all project rules.

Implement the following fixes in `api/`:
1. **F15g-04 (No HTTP inside DB transactions)**:
   - Refactor `api/src/modules/conversion/send.ts` to claim/read in a short transaction, release the transaction, execute Meta CAPI / Google HTTP calls outside any DB transaction, and write `sent`/`retrying`/`failed` in a second short transaction.
   - Refactor `api/src/modules/integrations/meta/service.ts` (`metaChoices` and `metaSaveChoices`) to match `tiktokSaveChoices`: read tokens/state in short tx -> execute all Meta Graph HTTP calls outside tx -> acquire `lockIntegration` and write in one short tx.
2. **F15g-05 (Chunked resumable CSV import)**:
   - Refactor `api/src/modules/integrations/csv/import-job.ts` so it no longer runs `SELECT * FROM csv_imports FOR UPDATE` per row. Read/slice rows in batches (e.g., 50–100 rows per transaction), project only needed columns in `beginCsv()` (`csv/service.ts`), advance `cursor` + `summary` per batch, set `'csv.import'` `retryLimit: 3` and `expireInSeconds: 1800` in `api/src/lib/queue/policy.ts`, and only mark `status = 'failed'` on permanent validation errors or final retry exhaustion.
3. **F15g-09 (Remove coarse `projects FOR UPDATE` & fix deadlock order)**:
   - Remove `projects FOR UPDATE` from `whatsapp/record-message.ts`, `whatsapp/state-sync.ts`, and the start of `leads/ingest.ts`; use contact-key-scoped `pg_advisory_xact_lock` / unique constraints for contact dedup.
   - Isolate round-robin cursor updates in `leads/assign.ts` and ensure consistent lock ordering so `assignLeadTx` and `ingestLeadTx` cannot deadlock.
4. **F15g-10 & F15g-14 (Rate limiting)**:
   - In `api/src/modules/auth/users.ts` (`inviteUserTx`), commit `hit()` in its own short `withSystem(null, ...)` transaction before business checks so `NOT_FOUND`/`CONFLICT` cannot roll back the rate-limit counter.
   - Add IP-only rules for `POST /auth/login` (`loginIp`), `POST /auth/reset/request` (`resetIp`), and apply `rules.tokenUse` to `POST /auth/invite/inspect`.
   - Add per-user rate limits for `POST /projects/:projectId/csv-imports`, `POST /leads/export`, `GET /reports/*`, `GET /events`, `POST /oauth/:platform/complete`, and apply `inboxPage` unconditionally on page 1 of `inbox/chats` and `inbox/messages`.
   - Write tests proving the N+1th request returns `429` with `Retry-After` and that failed `inviteUserTx` still increments the counter.
5. **F15g-15 (Worker concurrency, priorities & sweeps)**:
   - Configure per-queue `localConcurrency` and `pollingIntervalSeconds` (30–60s on cron-only queues) in `api/src/worker/registry.ts`.
   - Support `priority` in `api/src/lib/queue/index.ts` `enqueue()` so live lead/message webhooks and transactional emails run ahead of bulk history sync.
   - Fix `singletonKey` in `api/src/modules/integrations/hub/health-check.ts:154` (hourly bucket instead of `Date.now()`), and fan out hourly `adapter.refresh` probes into queued jobs so `integration.health` stays DB-only.

Run `pnpm typecheck`, `pnpm lint`, and `pnpm test` in `api/`. Summarize all changes and test results.
```

### Phase 2 — Review Prompt

```text
Perform an independent, adversarial code review of the Phase 2 F15g changes (`git diff` across `conversion/`, `integrations/meta/`, `integrations/csv/`, `leads/`, `whatsapp/`, `auth/`, `lib/rate-limit/`, `lib/queue/`, `worker/`).

Check strictly for:
1. **Concurrency & idempotency:** In `conversion/send.ts`, if two workers race or a crash occurs after HTTP succeeds but before the final DB write, can duplicate conversion events be sent or stuck permanently in a claimed state? Is there a lease expiry / sweep recovery?
2. **Deadlock & race safety:** In `leads/ingest.ts`, `leads/assign.ts`, `whatsapp/record-message.ts`, and `state-sync.ts`, verify contact deduplication under concurrent requests and verify lock ordering eliminates deadlocks.
3. **CSV resumability:** If the worker dies mid-batch in `csv/import-job.ts`, does restarting resume cleanly from `cursor` without duplicating leads or corrupting `summary` counts?
4. **Rate-limit bypass & UX:** Does every new rate limit return `429` with `Retry-After` (or intentionally silent `200`/`401` for anti-enumeration routes)? Could the new limits throttle normal legitimate UI usage (e.g., `/events` polling or rapid inbox tab switching)?
5. **Pool math vs `localConcurrency`:** Does the sum of `localConcurrency` across active queues stay safely below `worker`'s `DB_POOL_MAX`?

List findings by severity with exact `file:line`, and state clearly: **Approve** or **Changes Required**.
```

---

## Phase 3 · Database Indexes, Hot-Path Queries, Pagination & Pruning (`api/`)

Covers: `F15g-11`, `F15g-12`, `F15g-13`, `F15g-25`  
*(Note: Requires `git pull --rebase` and Docker Postgres for `pnpm db:generate` + single migration lane per `CLAUDE.md`.)*

### Phase 3 — Build Prompt

```text
Execute Phase 3 of the F15g optimization review (`docs/optimization/optimization-report.md`). Follow the single migration lane in `CLAUDE.md` (`git pull --rebase` before `pnpm db:generate`, never edit pushed migrations, never run `db:migrate` against prod).

Implement the following fixes in `api/`:
1. **F15g-11 (Composite, partial & trigram indexes — single migration)**:
   - Update schema definitions and generate one clean migration adding the missing indexes from `docs/optimization/optimization-report.md` §F15g-11:
     - `leads`: partial (`WHERE is_test = false`) `(project_id, stage_id, created_at DESC, id DESC)`, `(project_id, status, created_at DESC, id DESC)`, `(project_id, owner_id, created_at DESC)`, `(project_id, source)`, and open-lead `(contact_id, created_at DESC, id DESC) WHERE is_test = false AND status <> 'not_qualified'`.
     - `wa_conversations`: `(project_id, contact_id)` and `(project_id, number_id, last_message_at DESC, id DESC) WHERE last_message_at IS NOT NULL`.
     - `wa_messages`: `(conversation_id, ts DESC, id DESC)` and `(conversation_id, direction, ts)`.
     - `wa_numbers`: `(project_id, created_at, id)` and partial `(id) WHERE sync_state IN ('none', 'syncing')`.
     - `tasks`: `(project_id, lead_id)` and partial `(project_id, due_at, id) WHERE done_at IS NULL`.
     - `automation_rules`: `(project_id, created_at, id)` and partial `(project_id, trigger, created_at, id) WHERE enabled = true`.
     - `conversion_events`: `(project_id, created_at DESC, id DESC)` and partial `(project_id, state, created_at, last_attempt_at) WHERE state IN ('pending', 'retrying')`.
     - `webhook_events`: `(received_at DESC)`, `(project_id, provider, received_at DESC)`, and partial `(processed_at) WHERE processed_at IS NOT NULL`.
     - `notifications`: `(user_id, created_at DESC)` and `(user_id, project_id, created_at DESC)`.
     - Prune/aux indexes: `change_feed(at)`, `error_log(created_at)`, `csv_imports(finished_at)`, `users(role, status)`, plus `pg_trgm` GIN indexes on `contacts(name, email, phone_e164)`, `leads(campaign)`, `wa_messages(text) WHERE text IS NOT NULL`.
2. **F15g-12 (Hot-path query refactors)**:
   - `pipeline/service.ts`: replace 2N+1 `board()` loop with 2 queries (`GROUP BY stage_id` + `LATERAL`/`ROW_NUMBER()`); batch `deleteStage` and `reorderStages`.
   - `contacts/list.ts`: replace `wa_messages` join with `wa_conversations.last_message_at`; eliminate double `array_agg` scan via `count(*) over()`.
   - `projects/home.ts`: replace non-SARGable timezone cast with range bounds and replace `wa_messages` subquery with `wa_conversations_unreplied_idx` predicate.
   - `auth/sessions.ts`: skip `project_members` query when `role !== 'client'` (or `LEFT JOIN` in one query).
   - `whatsapp/inbox/summary.ts`: collapse 4 transactions into 1 `withTenant` query.
   - `reports/overview.ts` & `breakdown.ts`: consolidate 3 repeated window CTE executions into 1 SQL query; scope `contact_leads` CTE to contacts in window `w`.
   - `notifications/service.ts`: accept `roles: Role[]` in `notifyTx` and remove redundant `SELECT id FROM users`.
   - `webhooks/process.ts`: throttle `heartbeat()` DB writes in memory to once every 60s.
   - `events/service.ts:60`: cast parameters to `uuid` (`ANY($1::uuid[])`) instead of casting `ref_id::text`.
3. **F15g-13 & F15g-25 (Pruning & bounds)**:
   - Refactor `api/src/worker/jobs/maintenance.ts:prune()` into per-table batched deletes using `rowCount` (drop `.returning({ id })`). Delete consumed `wa_pending_names` rows in `whatsapp/record-message.ts` and prune stale `wa_pending_names` + `notifications` + stuck `webhook_events` (`sweep_count >= 10` after retention window).
   - Add safe upper `.limit()` caps to unbounded selects (`leads/notes.ts`, `contacts/profile.ts`, `projects/home.ts`, `automation/service.ts`), and where non-breaking, avoid unnecessary `contacts` join in `leads/list.ts` count query when `q.q` is empty.

Run `pnpm typecheck`, `pnpm lint`, `pnpm test` (including RLS isolation suite `tests/rls/`), and if Docker Postgres is available, record before/after `EXPLAIN (ANALYZE, BUFFERS)` plans in `docs/optimization/optimization-report.md`.
```

### Phase 3 — Review Prompt

```text
Perform an independent, adversarial code review of the Phase 3 F15g changes (`git diff` across `api/src/db/migrations/`, `api/src/modules/`, `api/src/worker/jobs/maintenance.ts`).

Check strictly for:
1. **RLS & tenant isolation:** Do all refactored queries (`pipeline/service.ts`, `contacts/list.ts`, `projects/home.ts`, `reports/*`, `inbox/summary.ts`, `resolveSession`) still execute strictly through `withTenant()`/`withSystem()` with zero cross-tenant leakage and client-safe projections preserved?
2. **Behavioral equivalence:** Do `contacts/list.ts` (`lastActivityAt`, `latestStatus`, `total`), `projects/home.ts` (timezone day boundary + unreplied count), `pipeline/service.ts` (`board` ordering + counts), and `reports/*` (MQL/SQL/median first reply) produce byte-for-byte identical results on edge cases (empty sets, ties, test leads, DST boundaries)?
3. **Migration & index safety:** Does the new migration touch any previously pushed migration? Are all new composite indexes leading with `project_id` where tenant-scoped? Are `pg_trgm` / partial index predicates aligned with the exact `WHERE` clauses in the queries?
4. **Prune safety:** Does `maintenance.ts` respect RLS prune policies? Could pruning `wa_pending_names`, `notifications`, or stuck `webhook_events` drop unread/in-flight operational data prematurely?
5. **Test coverage:** Are F15a RLS tests and module unit tests all green?

List findings by severity with exact `file:line`, and state clearly: **Approve** or **Changes Required**.
```

---

## Phase 4 · Outbound HTTP Resilience, Batching & Streaming Export (`api/` + `web/` export BFF)

Covers: `F15g-16`, `F15g-17`

### Phase 4 — Build Prompt

```text
Execute Phase 4 of the F15g optimization review (`docs/optimization/optimization-report.md`). Read `CLAUDE.md` first (no new dependencies without asking; never log tokens/PII).

Implement the following fixes:
1. **F15g-16 (Outbound HTTP resilience, token caching & batching)**:
   - In `api/src/modules/integrations/_shared/http.ts` and `api/src/modules/whatsapp/graph.ts`:
     - Parse `Retry-After` on `429`/`503` and Meta's `X-Business-Use-Case-Usage` / `X-App-Usage` headers; surface `retryAfterSec` so worker retries respect upstream pacing (`startAfter`).
     - Replace post-read `res.text()` size checks with streaming byte-counted `res.body.getReader()` reads that abort immediately past `maxBytes`.
     - Enforce `redirect: 'error'` and bounded reads across `google/oauth.ts`, `conversion/google/data-manager.ts`, `tiktok/api.ts:downloadCsv`, and `lib/email/transports.ts` (and call `await res.body?.cancel()` in `resendTransport`).
     - Add a lightweight per-platform circuit breaker (open for 30–60s after N consecutive `unavailable` failures, half-open probe) and 1–2 jittered retries for safe interactive calls (direct auth emails, idempotent OAuth/GETs).
     - Cap concurrency in `api/src/modules/integrations/linkedin/api.ts:listAccounts` (pool of 5 instead of unbounded `Promise.all`).
   - In `api/src/modules/conversion/send.ts` + `meta-capi.ts` + `google/data-manager.ts`:
     - Cache Google's short-lived access token encrypted in `integration_tokens` with `expiresAt` (matching Snapchat's `fresh()` pattern) instead of refreshing on every conversion event.
     - Support batching pending conversion events per `(projectId, platform)` where safe without changing idempotency (`event_id`).
2. **F15g-17 (Export efficiency)**:
   - In `api/src/modules/leads/export.ts`, stop selecting unused `leads.answers` JSONB on export queries.
   - Stream/chunk up to 10,000 leads via keyset pagination between `api` and `web/src/app/api/export/[kind]/route.ts` to avoid buffering giant JSON payloads and double whole-array Zod validation.

Add unit tests with mocked `fetch` for `Retry-After` propagation, streaming byte-limit abort, circuit breaker open/half-open/close transitions, Google token cache reuse, and chunked export. Run `node scripts/verify.mjs`.
```

### Phase 4 — Review Prompt

```text
Perform an independent, adversarial code review of the Phase 4 F15g changes (`git diff` across `integrations/_shared/`, `whatsapp/graph.ts`, `integrations/google/`, `integrations/tiktok/`, `integrations/linkedin/`, `conversion/`, `lib/email/`, `leads/export.ts`, `web/src/app/api/export/`).

Check strictly for:
1. **SSRF & security:** Is `redirect: 'error'` enforced on every outbound `fetch`? Does the streaming byte limiter cancel the reader cleanly without leaking sockets or memory? Are cached Google access tokens encrypted with AES-256-GCM via the existing token store and never logged?
2. **Retry & circuit breaker safety:** Are retries strictly restricted to idempotent or safe-to-retry calls (no duplicate non-idempotent side effects)? Does the circuit breaker fail fast without permanently locking out a recovered platform?
3. **Conversion idempotency:** If a batched CAPI or Data Manager call partially fails, are individual `conversion_events` rows updated accurately (`sent` vs `retrying`/`failed`) without losing events or double-reporting?
4. **Export parity:** Does the streamed/chunked CSV export preserve exact CSV formula-injection escaping (`web/src/lib/csv.ts`), column order, client-safe field projection, 10,000-row cap, and audit logging?
5. **Tests & contracts:** If any shared contract changed, was `node scripts/sync-contracts.mjs` run? Are all unit tests deterministic (no real network calls or flaky timers)?

List findings by severity with exact `file:line`, and state clearly: **Approve** or **Changes Required**.
```

---

## Phase 5 · Frontend Load Time, Bundles, Polling, Waterfalls & Caching Headers (`web/`)

Covers: `F15g-18`, `F15g-19`, `F15g-20`, `F15g-21`, `F15g-22`

### Phase 5 — Build Prompt

```text
Execute Phase 5 of the F15g optimization review (`docs/optimization/optimization-report.md`). Read `CLAUDE.md` and `skills/yan-crm-brand-guidelines/SKILL.md` first (no new dependencies, no caching of tenant data, Tailwind logical properties only, English strings in `messages/en/*.json`).

Implement the following fixes in `web/`:
1. **F15g-18 (Bundles, dynamic imports & client boundaries)**:
   - Extract zero-dependency constants/pure helpers (`LOCALE_IN_URL`, `PAGE_SIZES`, `can()`, enum tuples, min/max constants) into Zod-free modules so client components (`routing.ts`, `routes.ts`, `pagination.tsx`, `*-url.ts`, etc.) stop pulling `zod` into the shared client bundle. Stop re-parsing same-origin BFF responses with Zod in `bell.tsx` and `inbox-workspace.tsx`.
   - Use `next/dynamic` for conditional heavy overlays: `ConnectWizard` (move `useIntegrationError` out of `wizard.tsx` first), `DisconnectDialog`, `LeadDrawer`, `ContactDrawer`, and `TaskForm`.
   - Scope `<NextIntlClientProvider>` messages per route/layout so `web/src/app/[locale]/layout.tsx` only sends shell/shared namespaces (`common`, `ui`, `shell`, `errors`) instead of all 54 KB.
   - Delete dead legacy `web/src/components/integrations/whatsapp-card.tsx` (+ its test) and remove unnecessary `'use client'` from the 8 pure presentational components listed in `F15g-18`.
2. **F15g-19 (Polling & live updates)**:
   - In `web/src/lib/inbox/use-inbox-poll.ts`, store `body`, `paused`, `post`, and `onData` in refs so `useEffect` only re-subscribes on `[projectId, source]` (eliminates cursor resets on chat click/search).
   - In `web/src/lib/inbox/signal.ts`, stop calling `onSignal(TICK)` on `/api/events` errors (respect backoff / `Retry-After`), add an `inflight` guard + `AbortController`, and deduplicate `visibilitychange` + `focus`.
   - Switch `web/src/components/contacts/contacts-screen.tsx` from 5s `useAutoRefresh` to 30s cursor-based `useEventsRefresh`.
   - Consolidate `Bell` (`web/src/components/shell/bell.tsx`) onto a shared tab-wide `/api/events` subscription (`kind === 'notification'`) and pass `acceptKinds` so WhatsApp messages don't refresh Leads/Overview.
3. **F15g-20 (RSC waterfalls & BFF hardening)**:
   - Parallelize `AppLayout` (`(app)/layout.tsx`), `ClientUsersPage` (`settings/client-users/page.tsx`), and `AuditPage` (`audit/page.tsx`); load initial `LeadNotes` on the server in `leads/page.tsx`.
   - In `web/src/lib/api/client.ts`, log redacted structured JSON on 502 catch/Zod failures, fix `init.text` default method (`POST`), pass `timeoutMs: 28_000` for CSV import/export, add `AbortSignal.timeout(5_000)` to `web/src/app/api/forms/[key]/route.ts`, and forward `x-request-id` in `web/src/proxy.ts`.
4. **F15g-21 (Rendering & UX resilience)**:
   - Cache `Intl.*Format` instances in `web/src/lib/i18n/format.ts` and `web/src/lib/inbox/thread-days.ts`; memoize `groupByDay` in `MessageList` and precompute client timezone map in `AuditScreen`.
   - Extract `ContactsToolbar` from `ContactsScreen` so typing doesn't re-render `ContactsTable`; wrap `ChatRow` and `MessageBubble` in `React.memo`.
   - Add `loading.tsx` for `settings/`, `pipeline/`, `tasks/`, `integrations/` and add `web/src/app/global-error.tsx`.
   - Add synchronous ref double-submit guards to all 14 forms/controls listed in `F15g-21` (`ExportButton`, `MarkControl`, `InviteUser`, `AddClient`, `RulesCard`, `StagesPanel`, `HoursForm`, `QualificationForm`, `AutomationForm`, `ConversionMappings`, `LoginForm`, `ResetRequestForm`, `LeadNotes`, `TaskRowAction`, `Bell`).
5. **F15g-22 (Caching & font headers)**:
   - Add `Cache-Control` in `web/next.config.ts` for `/fonts/:path*` (`public, max-age=31536000, immutable`), `/brand/:path*`, and `/forms.js` (or migrate fonts to `next/font/local` for automatic preload + hashed URLs).
   - Extend `cache-control: private, no-store` in `web/src/proxy.ts` to `auth` routes, `/`, early redirects (with `referrer-policy: no-referrer`), and OAuth callback redirects.

Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` in `web/`. Record before/after `next build` route sizes and summarize all changes.
```

### Phase 5 — Review Prompt

```text
Perform an independent, adversarial code review of the Phase 5 F15g changes (`git diff` across `web/`).

Check strictly for:
1. **Zero tenant caching rule:** Confirm `cacheComponents: false` remains untouched, every `fetch` to `api` still uses `cache: 'no-store'`, and `private, no-store` is set on all `protected`, `auth`, `/`, OAuth callback, and BFF API responses (including error responses). Confirm `immutable` caching applies ONLY to static public assets (`/fonts/*`, `/_next/static/*`).
2. **i18n & RTL safety:** After scoping `<NextIntlClientProvider>` namespaces, verify no client component throws a missing-translation error on any route (including modals, toasts, error panels, and auth screens). Verify zero physical-direction Tailwind classes (`ml-`, `pl-`, `left-`, `text-left`) were introduced.
3. **Polling correctness:** Verify `useInboxPoll` does not suffer stale closures after moving callbacks to refs, `eventsSource` cleans up listeners and aborts in-flight fetches on unmount, and `Bell` still updates unread counts promptly when a notification arrives or is marked read.
4. **Double-submit & UX:** Verify ref guards always reset in `finally` (never permanently locking a button after a failed request or thrown error), and form state survives failed submits.
5. **Bundle & build proof:** Confirm `pnpm build`, `pnpm typecheck`, `pnpm lint` (including logical-CSS check), and `pnpm test` all pass in `web/`, and check that `zod` is no longer in the shared client chunks.

List findings by severity with exact `file:line`, and state clearly: **Approve** or **Changes Required**.
```

---

## Final Gate (After All Phases)

Run from the repo root before pushing to `origin/master`:
```bash
node scripts/verify.mjs --all
```
Update `docs/optimization/optimization-report.md` with before/after measurements (query plans, `next build` sizes, staging Lighthouse/RTT when available) and refresh the summary in `docs/HANDOVER.md`.
