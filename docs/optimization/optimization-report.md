# F15g · Optimization and Production-Practice Code Review

Date: 2026-12-11 (on `origin/master` `d16452c`)  
Spec: `docs/specs/F15g-optimization-review.md` · Tracker: `F15.11`  
Scope: Full static code review of `api/`, `worker`, Postgres schemas/migrations, `web/` (BFF + client), and Railway operations (Docker/staging live measurements deferred where unavailable).

---

## Executive Summary

The codebase has a strong architectural foundation (strict RLS via `withTenant`/`withSystem`, stateless sessions and rate limits in Postgres, `cacheComponents: false`, `trustProxy` set to 1 hop, per-request `React.cache()`, and zero heavy chart/date libs in `web`).

However, a deep code review uncovered **high-impact scalability, latency, and production-resilience issues** that will surface under real multi-tenant traffic:

1. **Availability & Pool/Lock Risks (P0 — fix before scale/go-live):**
   - Public, unthrottled `GET /health` runs an **N+1 transaction loop across every project** (`integrationStates`) plus a **full sequential scan** of `webhook_events` (`max(received_at)`), creating both a DoS vector and a Railway healthcheck timeout risk (`web`'s `/api/health` times out at 3s).
   - **External HTTP calls inside open DB transactions** (`conversion/send.ts`, `integrations/meta/service.ts`) hold pooled connections and `FOR UPDATE` locks for 10–60+ seconds.
   - **CSV import worker (`csv/import-job.ts`)** reads the entire up-to-5 MiB `rows` JSONB blob on **every single row** (O(N²) I/O — up to ~50 GB transferred for 10k rows) with `retryLimit: 0` (broken resumability).
   - **Coarse `projects FOR UPDATE` lock** in `leads/ingest.ts`, `whatsapp/record-message.ts`, and `whatsapp/state-sync.ts` serializes all lead ingest + WhatsApp traffic for a client behind one row lock (with a deadlock risk against `leads/assign.ts`).
   - **Connection pool & shutdown hygiene:** `worker` opens **3 separate DB pools** (22 connections/replica -> 34 per 1+1 pair, 68 during deploy overlap); `pg.Pool` has no `pool.on('error')` handler (uncaught crash on DB restart); `server.ts` and `worker/index.ts` do not close `pg.Pool` (or `stopQueue()` in `api`) on `SIGTERM`.
   - **Observability bug:** `worker/registry.ts:80-85` downgrades **all `warn` and `error` job logs to `info`**, hiding worker failures from log alerts.

2. **Database Query & Index Optimization (P1):**
   - Missing composite/partial indexes on `leads` (`stage_id`, `owner_id`, `source`, `(project_id, status, created_at DESC, id DESC)`), `wa_conversations` (`(project_id, contact_id)`), `wa_messages`, `wa_numbers`, `tasks`, `automation_rules` (zero indexes besides PK), `conversion_events`, `webhook_events`, `notifications`, and 4 of the 8 `prune()` tables.
   - **Hot-path N+1 & full scans:** `pipeline/service.ts:board()` runs **2N+1 queries** (up to 41 per Kanban load); `contacts/list.ts` scans all `wa_messages` (ignoring `wa_conversations.last_message_at`) and runs `array_agg` twice; `projects/home.ts` uses a non-SARGable timezone cast + correlated `wa_messages` scan; `auth/sessions.ts:resolveSession()` runs an unnecessary `project_members` query on every staff request; `reports/overview.ts` & `breakdown.ts` run the window CTE 3 times; `whatsapp/inbox/summary.ts` opens 4 transactions per poll.
   - **Unbounded tables:** `notifications`, `wa_pending_names` (never deleted even after consumption), terminal `conversion_events`, and stuck `webhook_events` (`sweep_count >= 10`) grow without bound; `maintenance.ts:prune()` runs 8 unbatched `DELETE ... RETURNING` in one transaction.

3. **Frontend Load Time, Bundles & Polling (P1):**
   - **Client bundle bloat:** `zod` (~50–60 KB) is pulled into the shared client bundle on every route via `routing.ts`, `routes.ts`, and `bell.tsx`; `LocaleLayout` embeds **54 KB** of i18n JSON into every HTML response; **zero `next/dynamic`** splitting is used for heavy conditional overlays (notably the ~2,100-line `ConnectWizard`, `LeadDrawer`, `ContactDrawer`, `TaskForm`).
   - **Polling bugs:** `useInboxPoll` tears down and resets its `/api/events` cursor on every chat click/search/tab change; `ContactsScreen` still does a blind 5-second `router.refresh()`; `Bell` runs a duplicate 30s `/api/notifications` poller alongside `/api/events`; `eventsSource` triggers full page refreshes *on `/api/events` errors* (amplifying outages) and double-fires on tab focus.
   - **Main-thread jank & UX resilience:** `AuditScreen` allocates **~500 `Intl.*Format` instances per render**; 14 forms/buttons lack synchronous double-submit guards (`ExportButton`, `MarkControl`, `InviteUser`, `AddClient`, etc.); `AppLayout`, `AuditPage`, and `ClientUsersPage` have sequential RSC fetch waterfalls.
   - **Static & security caching:** `/fonts/*`, `/brand/*`, and `/forms.js` have no `Cache-Control` headers (revalidated on every load); `auth` routes, `/`, early proxy redirects, OAuth callback redirects, and `api` `/health` miss `Cache-Control: private, no-store`.

---

## Complete Ranked Findings

### P0 · Availability, Pool Safety & Critical Bottlenecks

| ID | Area | Evidence (`file:line`) | Issue | Recommended Fix | Owner | Status |
|---|---|---|---|---|---|---|
| F15g-01 | DB Pooling | `api/src/db/index.ts:17` | `pg.Pool({ max: 10 })` had no `idleTimeoutMillis` or `connectionTimeoutMillis` | Added `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 5_000` | Alex | **Fixed** (needs test) |
| F15g-02 | Fastify Limits | `api/src/lib/http/plugin.ts:55-62` | No explicit default `bodyLimit`, `requestTimeout`, `connectionTimeout`, `keepAliveTimeout`, or `maxParamLength` | Added `bodyLimit: 256 KiB`, `requestTimeout: 30s`, `connectionTimeout: 10s`, `keepAliveTimeout: 65s`, `maxParamLength: 200` | Alex | **Fixed** (needs test) |
| F15g-03 | Health / DoS | `api/src/routes/health.ts:22-30`, `api/src/modules/integrations/hub/health-check.ts:313-346` | Public unthrottled `GET /health` runs 1+N sequential DB txns (1 per project) + full seq scan `max(received_at)` on `webhook_events`; `web` `/api/health` times out at 3s | Keep `/health` O(1) (`pingDb` + `queueHealth` or cached 60s snapshot), add `webhook_events(received_at DESC)` index, replace N+1 loop with 1 aggregate query | Alex | **Fix before go-live** |
| F15g-04 | TX & Locks | `api/src/modules/conversion/send.ts:50-170`, `api/src/modules/integrations/meta/service.ts:209-257, 282-391` | External HTTP calls (Meta Graph, Meta CAPI, Google OAuth + Data Manager) run **inside open DB transactions** holding `FOR UPDATE` locks and pooled connections for 10–60s+ | Claim/read in short tx -> close tx -> execute HTTP -> write result in second short tx (matches `tiktokSaveChoices`) | Alex | **Fix before go-live** |
| F15g-05 | Worker / CSV | `api/src/modules/integrations/csv/import-job.ts:44-146`, `api/src/lib/queue/policy.ts:33` | `SELECT * FROM csv_imports FOR UPDATE` runs per row, transferring entire up-to-5 MiB `rows` JSONB blob up to 10,000 times (O(N²)); `retryLimit: 0` + `catch` marks transient errors permanently failed | Read/chunk rows in batches of 50–200 per tx, advance cursor per batch, set `retryLimit: 3`, only mark failed on permanent validation errors | John | **Fix before go-live** |
| F15g-06 | Pool Budget & Crash | `api/src/db/index.ts:16-24`, `api/src/worker/index.ts:13`, `api/src/lib/queue/index.ts:14-21` | `pg.Pool` has **no `pool.on('error')`** (uncaught crash on DB failover/reset); `worker` opens 3 pools (22 conns -> 34/pair, 68 during deploy overlap) because `enqueue()` creates a 2nd `PgBoss` | Add `pool.on('error')`, inject worker's `boss` into `lib/queue/index.ts`, make `DB_POOL_MAX`/`BOSS_POOL_MAX` env-configurable, add `statement_timeout` & `idle_in_transaction_session_timeout` | Alex | **Fix before go-live** |
| F15g-07 | Graceful Shutdown | `api/src/server.ts:8-14`, `api/src/worker/index.ts:20-28` | `server.ts` never calls `stopQueue()` or `pool.end()`; `worker/index.ts` never calls `pool.end()` and `boss.stop` 30s timeout races Railway's `SIGKILL`; no re-entrancy guard | Export `closePool()`, guard with `stopping`, drain `app.close()`/`boss.stop({ timeout: 20_000 })` -> `stopQueue()` -> `closePool()` | Alex | **Fix before go-live** |
| F15g-08 | Observability | `api/src/worker/registry.ts:80-85` | Logger wrapper maps `warn` and `error` to `log.info` on `stdout`, silencing all worker job failures from error/warn log alerts | Forward `warn` -> `log.warn` and `error` -> `log.error` | Alex | **Fix before go-live** |
| F15g-09 | Lock Contention | `api/src/modules/leads/ingest.ts:50-54`, `leads/assign.ts:49-90`, `whatsapp/record-message.ts:136-140`, `whatsapp/state-sync.ts:33-37` | Coarse `projects FOR UPDATE` serializes all lead ingest + WA messages/backfill per tenant; `assignLeadTx` locks `leads` then `projects` (reverse of `ingestLeadTx` -> deadlock risk) | Replace `projects FOR UPDATE` with contact-key advisory lock / unique constraint; isolate round-robin cursor lock & enforce consistent lock order | Both | **Fix before go-live / P1** |
| F15g-10 | Rate Limit Bug | `api/src/modules/auth/users.ts:85-118`, `auth/service.ts:67-76,305`, `auth/users.ts:264-291` | `inviteUserTx` runs `hit()` inside the mutating tx, so `NOT_FOUND`/`CONFLICT` rolls back the counter; `/auth/login` & `/auth/reset/request` lack IP-only buckets; `/auth/invite/inspect` has no limit | Commit `hit()` in its own short tx before business checks; add `loginIp`, `resetIp`, and `tokenUse` on `inspectInvite` | Alex | **Fix before go-live** |

---

### P1 · High-Impact Query, API, Worker & Frontend Optimizations

#### Database Queries & Indexes
- **F15g-11 · Missing composite/partial/trigram indexes (Alex — Migration):**
  - `leads` (`api/src/modules/leads/schema.ts:37-41`): add partial indexes (`WHERE is_test = false`) on `(project_id, stage_id, created_at DESC, id DESC)`, `(project_id, status, created_at DESC, id DESC)`, `(project_id, owner_id, created_at DESC)`, `(project_id, source)`, and `(contact_id, created_at DESC, id DESC) WHERE is_test = false AND status <> 'not_qualified'`.
  - `wa_conversations` (`whatsapp/schema.ts:68-74`): add `(project_id, contact_id)` and `(project_id, number_id, last_message_at DESC, id DESC) WHERE last_message_at IS NOT NULL`.
  - `wa_messages` (`whatsapp/schema.ts:93`): add `(conversation_id, ts DESC, id DESC)` and `(conversation_id, direction, ts)`.
  - `wa_numbers` (`whatsapp/schema.ts:44-48`): add `(project_id, created_at, id)` and partial `(id) WHERE sync_state IN ('none', 'syncing')`.
  - `tasks` (`tasks/schema.ts:19-22`): add `(project_id, lead_id)` and partial `(project_id, due_at, id) WHERE done_at IS NULL`.
  - `automation_rules` (`automation/schema.ts:5-14`): has **zero** indexes besides PK; add `(project_id, created_at, id)` and partial `(project_id, trigger, created_at, id) WHERE enabled = true`.
  - `conversion_events` (`conversion/schema.ts:44-47`): add `(project_id, created_at DESC, id DESC)` and partial `(project_id, state, created_at, last_attempt_at) WHERE state IN ('pending', 'retrying')`.
  - `webhook_events` (`webhooks/schema.ts:24-27`): add `(received_at DESC)`, `(project_id, provider, received_at DESC)`, and partial `(processed_at) WHERE processed_at IS NOT NULL`.
  - `notifications` (`notifications/schema.ts:20`): add `(user_id, created_at DESC)` and `(user_id, project_id, created_at DESC)`.
  - Prune & aux indexes: `change_feed(at)`, `error_log(created_at)`, `csv_imports(finished_at)`, `users(role, status)`, plus `pg_trgm` GIN indexes for `ILIKE '%...%'` on `contacts(name, email, phone_e164)`, `leads(campaign)`, and `wa_messages(text)`.
- **F15g-12 · Hot-path N+1 & redundant queries (John/Alex):**
  - `pipeline/service.ts:352-373` (`board`): **2N+1 queries** (up to 41 per Kanban load) -> replace with 1 `GROUP BY stage_id` count + 1 `LATERAL`/`ROW_NUMBER()` query; batch `deleteStage` (`:232-248`) & `reorderStages` (`:182-187`).
  - `contacts/list.ts:67-124`: joins and scans **all `wa_messages`** instead of reading `wa_conversations.last_message_at`, and runs `array_agg` twice -> use `wa_conversations.last_message_at` + `count(*) over()`.
  - `projects/home.ts:45-53`: non-SARGable `(l.created_at AT TIME ZONE p.timezone)::date` + correlated `wa_messages` scan -> use SARGable range bounds + `wa_conversations.last_inbound_at > last_outbound_at` (`wa_conversations_unreplied_idx`).
  - `auth/sessions.ts:44-84` (`resolveSession`): runs a 2nd `project_members` query on every staff request -> `LEFT JOIN` or skip when `role !== 'client'` (halves DB round-trips on every authenticated request).
  - `whatsapp/inbox/summary.ts:18-32`: opens **4 transactions per poll** -> collapse into 1 `withTenant` query.
  - `reports/overview.ts:40-96` & `breakdown.ts:34-68`: run the window CTE 3 times -> combine into 1 SQL query; filter `contact_leads` CTE to contacts in window `w`.
  - `notifications/service.ts:39-56` (`notifyTx`): callers loop per role + redundant `SELECT id FROM users` -> accept `roles: Role[]` in 1 bulk insert.
  - `webhooks/process.ts:47-52` (`heartbeat`): writes a DB transaction after every single message/contact/thread -> throttle in memory to once every 60s.
- **F15g-13 · Unbounded tables & `prune()` hygiene (Alex):**
  - `api/src/worker/jobs/maintenance.ts:32-93`: runs 8 unbatched `DELETE ... RETURNING` in 1 tx (4 without indexes). Switch to per-table batched deletes using `rowCount`.
  - Delete `wa_pending_names` rows when consumed (`record-message.ts:106-114`) + prune stale rows; add `notifications` prune; scrub/close permanently stuck `webhook_events` (`sweep_count >= 10`). Archival/retention for `audit_log` & `conversion_events` is a PRD Extra (Vansh approval).

#### API, Outbound HTTP & Worker Efficiency
- **F15g-14 · Missing rate limits on expensive authenticated routes (Alex):** Add per-user caps on `POST /projects/:projectId/csv-imports`, `POST /leads/export`, `GET /reports/*`, `GET /events`, `POST /oauth/:platform/complete`, and apply `inboxPage` unconditionally on page 1 of `inbox/chats` and `inbox/messages`.
- **F15g-15 · Worker concurrency, priorities & idle polling (Alex):**
  - `worker/registry.ts:65-73` runs all 13 queues at `localConcurrency: 1` (head-of-line blocking: a 30m WA history sync blocks all live lead/message webhooks; a 60s TikTok poll blocks all tenants). Set per-queue `localConcurrency` (e.g., 3–5 for IO-bound queues) and add `priority` in `lib/queue/index.ts`.
  - Tune `pollingIntervalSeconds` (currently 2s across all 13 queues = ~6.5 idle QPS -> set 30–60s on cron-only queues).
  - Fix broken `singletonKey` using `Date.now()` in `integrations/hub/health-check.ts:154` (use hourly bucket).
  - Fan out hourly `adapter.refresh` HTTP probes in `integration.health` into per-integration jobs so the 5m sweep stays DB-only.
- **F15g-16 · Outbound HTTP resilience, batching & token caching (Alex):**
  - Respect `Retry-After` and Meta `X-Business-Use-Case-Usage` / `X-App-Usage` headers in `whatsapp/graph.ts` and `_shared/http.ts`.
  - Add per-platform circuit breaker and bounded 1–2 retries with jitter on interactive/idempotent calls (especially direct 2FA/reset emails in `lib/email/transports.ts` and OAuth).
  - Cache Google's ~1h access token in `integration_tokens` instead of calling `refreshAccessToken()` on every conversion event (`conversion/send.ts:245`), and batch Meta CAPI / Google Data Manager sends.
  - Stream-bound response reads (`getReader()`) and enforce `redirect: 'error'` on `google/oauth.ts`, `data-manager.ts`, `tiktok/api.ts:downloadCsv`, and `resendTransport` (plus `res.body?.cancel()`).
- **F15g-17 · Streaming CSV export & response compression (John/Alex):**
  - `leads/export.ts:30-58` + `web/src/app/api/export/[kind]/route.ts:51-71` buffers 10,000 rows (including unused `answers` JSONB), Zod-parses twice, and transmits uncompressed JSON. Drop `answers` from the query and stream keyset chunks.
  - Evaluate `@fastify/compress` (requires dependency approval) for large `api` -> `web` JSON payloads.

#### Frontend Load Time, Bundles, Polling & UX
- **F15g-18 · Client bundle bloat (`zod` + 54 KB i18n + zero `next/dynamic`) (John):**
  - Split zero-dependency constants/helpers (`LOCALE_IN_URL`, `PAGE_SIZES`, `can()`, enum tuples) out of Zod contract files (`contracts/common.ts`, `contracts/session.ts`, `*-url.ts`) and stop re-validating same-origin BFF JSON with Zod in `bell.tsx` & `inbox-workspace.tsx`.
  - Dynamically import (`next/dynamic`) conditional heavy overlays: `ConnectWizard` (~2,100 lines in `hub-grid.tsx:18-21`), `DisconnectDialog`, `LeadDrawer`, `ContactDrawer`, and `TaskForm`.
  - Scope `<NextIntlClientProvider>` namespaces per layout/feature instead of embedding all 54 KB of `messages/en/*.json` in `web/src/app/[locale]/layout.tsx:33`.
  - Remove dead legacy `web/src/components/integrations/whatsapp-card.tsx` and unnecessary `'use client'` from 8 presentational components (`form-error`, `password-rules`, `inbox-banners`, `media-placeholder`, `new-message-announcer`, `readonly-bar`, `wizard-stages`, `client-mark-cell`).
- **F15g-19 · Polling bugs & duplicate pollers (John):**
  - `web/src/lib/inbox/use-inbox-poll.ts:19-67`: store `body`/`paused`/`post`/`onData` in refs so clicking a chat or typing in search stops tearing down `eventsSource` and resetting `cursor = null`.
  - `web/src/lib/inbox/signal.ts:69-85`: do **not** call `onSignal(TICK)` when `/api/events` fails (amplifies incidents); add `inflight` guard + `AbortController` to stop double-fetching on `visibilitychange` + `focus`.
  - `web/src/components/contacts/contacts-screen.tsx:57-61`: replace blind 5s `useAutoRefresh` (`router.refresh()`) with 30s cursor-based `useEventsRefresh`.
  - Consolidate `Bell`'s unconditional 30s `/api/notifications` poller (`bell.tsx:40`) into a single shared tab-wide `/api/events` subscription (`kind === 'notification'`), and filter `acceptKinds` so WhatsApp messages don't trigger `router.refresh()` on Leads/Overview.
- **F15g-20 · Server Component waterfalls & BFF client hardening (John):**
  - Parallelize `AppLayout` (`(app)/layout.tsx:18-19`: `requireSession` + `getProjectOptions`), `ClientUsersPage` (`settings/client-users/page.tsx:20-26`: `getProject` + `getUsers`), and `AuditPage` (`audit/page.tsx:20-33`); fetch `LeadNotes` on the server in `leads/page.tsx`.
  - In `web/src/lib/api/client.ts:68-80`, log redacted structured JSON on network/timeout/Zod 502s (currently silently swallowed), add `AbortSignal.timeout(5_000)` to `web/src/app/api/forms/[key]/route.ts:59`, set `timeoutMs: 28_000` on CSV import/export, fix `x-request-id` forwarding in `web/src/proxy.ts`, and configure a keep-alive undici `Agent` with single retry on idempotent `GET` socket resets.
- **F15g-21 · Main-thread `Intl` storms, re-renders, skeletons & double-submit guards (John):**
  - Memoize/cache `Intl.*Format` in `lib/i18n/format.ts` and `lib/inbox/thread-days.ts` (`AuditScreen` currently allocates ~500 `Intl` instances per render).
  - Extract `ContactsToolbar` so search typing doesn't re-render `ContactsTable`; add `React.memo` to `ChatRow`/`MessageBubble`.
  - Add `loading.tsx` for `settings/`, `pipeline/`, `tasks/`, `integrations/` and root `web/src/app/global-error.tsx`.
  - Add synchronous ref double-submit guards to 14 forms/controls (`ExportButton`, `MarkControl`, `InviteUser`, `AddClient`, `RulesCard`, `StagesPanel`, `HoursForm`, `QualificationForm`, `AutomationForm`, `ConversionMappings`, `LoginForm`, `ResetRequestForm`, `LeadNotes`, `TaskRowAction`, `Bell`).
- **F15g-22 · Caching headers & font preloading (John):**
  - Add `Cache-Control` in `web/next.config.ts` for `/fonts/*` (`public, max-age=31536000, immutable` — or migrate to `next/font/local` for automatic preloading + hashed URLs), `/brand/*`, and `/forms.js`.
  - Extend `Cache-Control: private, no-store` in `web/src/proxy.ts` to `auth` routes, `/`, early redirects, OAuth callback redirects, and unconditionally on `api` `onSend` (including `/health`).

#### Platform, Deploy Safety & Topology
- **F15g-23 · Cross-region DB latency (NL `web`/`api` -> US Postgres) (Alex / Vansh):** Every authenticated request pays ~11–12 sequential SQL RTTs (`resolveSession` + `withTenant`). At ~100ms NL->US RTT that is >1.1s per API call before query execution. Co-locating Postgres in Europe West (Amsterdam) is the single largest latency win (requires Vansh's F16a C6 decision + legal update + dedicated migration spec; never done under F15g).
- **F15g-24 · Migration safety & log noise (Alex):**
  - Add `pg_advisory_lock` + `SET lock_timeout = '10s'` in `api/src/db/migrator.ts` so `preDeployCommand` DDL never causes lock-queue pileups.
  - Add Pino `redact` paths in `api/src/lib/http/plugin.ts:37`, log successful `/health`, `/events`, `/inbox/summary` at `debug`, and inject `env.LOG_LEVEL` into the 8 worker modules currently hardcoding `'info'`.
  - Add `uncaughtException`/`unhandledRejection` JSON logging in `server.ts` & `worker/index.ts`.
- **F15g-25 · Pagination off `OFFSET` (John):** Migrate `leads/list.ts:67` and `contacts/list.ts:123` from `.offset()` to keyset cursor pagination, and bound unbounded selects (`notes`, `contacts/profile`, `projects/home`, `automation_rules`).
- **F15g-26 · Dependency hygiene (Both):** Monthly patch updates (`pg-boss` 12.38.2->12.41.0, `next` 16.4.6->16.5.1, `next-intl` 4.15.1->4.17.2); hold TypeScript 7 major upgrade post-launch.
- **F15g-27 · Tenant Data Caching (Rejected):** Any proposal to cache tenant data (`use cache`, fetch cache, `unstable_cache`) is rejected per `CLAUDE.md` / `ARCHITECTURE §9`.
