# F15g · Optimization and production-practice review
Owner: Both (Alex: api, worker, database, Railway; John: web, bundles, browser performance) · Days 22–23 · Release none (hardening) · Tracker: F15.11 · PRD: [F15](../PRD.md#f15)

## Goal
One high-level scan of the whole backend and frontend produces a ranked list of optimizations and production-practice gaps (rate limiting, indexing, pooling, caching rules, payloads, bundles, observability), with the few risky ones fixed before go-live and the rest in a dated backlog.

This is a review, not a rewrite. It is deliberately shallow: breadth over depth, one pass per area, each finding in a line or two.

## Sub-features
| # | Sub-feature | Est. |
|---|---|---|
| S1 | Backend scan: api, worker, database | 1 d (breadth only; deeper findings go to the backlog) |
| S2 | Frontend scan: web, BFF, browser | 0.5 d |
| S3 | Platform and operations scan: Railway, networking, observability | 0.5 d |
| S4 | Rank, fix the must-fix items, publish the backlog | 0.5 d (the fix list is capped by the window; leftovers go to F15d as P1 bugs) |

## Rules
- **Evidence over opinion.** Each finding cites a file and line, a query plan, a build-output number, or a measurement. "Might be slow" is not a finding.
- **No new dependencies** and no installed analyzers in the apps. Use pinned one-off tools (`npx knip@<version>`, run from a scratch copy, never from the repo), Postgres built-ins (`EXPLAIN`, `pg_stat_*`), `next build` output, and Lighthouse from Chrome. Ask before adding anything permanent.
- **Measure on a scratch database with seed data scaled up** (a script that inserts, say, 50 clients and 100,000 leads into a local or throwaway Postgres, never into staging or production). Use staging only for read-only timings (round trips, Lighthouse) with its normal seed data. No load test; a handful of single-request timings and the plans are enough.
- **Project rules still win.** No caching of tenant data (`use cache`, fetch cache, `unstable_cache`): any item that proposes it is rejected. Caching below means static assets, public pages and non-tenant lookups only. No new features; an optimization that changes behaviour is an Extra and waits.
- **Fix in this spec only** what is a correctness or availability risk (a missing index on a hot query, an unbounded public route, an unbounded table). Everything else goes into the backlog.
- Each finding: id `F15g-NN`, area, impact (High, Medium, Low), effort (Quick under half a day, Medium, Large), evidence, suggested change, owner, decision (fix now, backlog, rejected with reason).

## S1 · Backend scan (api, worker, database)

**Database and indexing**
- List every query on a hot path (leads list and filters, lead drawer, contacts, overview and reports aggregates, inbox, tasks due, kanban by stage, audit viewer, events feed, outbox pickers, webhook lookups by `external_id`). Run `EXPLAIN (ANALYZE, BUFFERS)` as the tenant role at scale; flag sequential scans on large tables, sorts spilling to disk, and plans that ignore RLS-friendly indexes.
- Index review: every foreign key and every `project_id` filter has a matching index; composite indexes lead with `project_id` and match the common filter and sort; partial indexes for queue-like states (pending outbox, unreviewed leads, open tasks); unique keys for idempotency (`(project_id, source, external_id)`, webhook `external_id`); drop unused or duplicate indexes (`pg_stat_user_indexes`).
- Pagination: keyset (cursor) instead of `OFFSET` on large lists; a hard maximum page size on every list route; count queries not run on every page.
- N+1 and chatty code: loops that query per row, services called in a loop, lead drawer assembling from many round trips instead of a few queries.
- Transactions and locks: no long transactions around network calls; `FOR UPDATE` scopes are small; ingest lock on the project row does not serialize all leads of a busy client.
- Growth: size per table projected for one year (`webhook_events`, `audit_log`, `change_feed`, `conversion_outbox`, `error_log`, `rate_limits`, pg-boss archive, WhatsApp messages). For each: does the existing `prune()` maintenance job (`api/src/worker/jobs/maintenance.ts`) already cover it, and is the growth bounded? Data-retention tooling is on the PRD Cut list, so this spec only checks existing cleanup and lists unbounded tables; any new retention policy is an Extra. Autovacuum settings for the high-churn tables.
- Connection pool: `pg` pool size per process (api, worker) against Railway Postgres `max_connections`; pg-boss pool; idle timeouts; behaviour when the pool is exhausted (queue, not crash).
- Query hygiene: `SELECT` only needed columns on wide rows, JSONB access without an index, case-insensitive search (`ILIKE`) on large text without a trigram index, `count(*)` on big tables.

**Rate limiting and abuse protection**
- Make one table of every public and authenticated route with its limit, key (IP, account, API key, project) and window. Gaps to look for: reset and invite confirm (R1-01), invite send (R1-09), health, website forms per key and per IP, webhook receivers, OAuth callbacks, CSV import and export, search and list routes, and the sign-in IP source behind Railway's proxy (R1-02).
- Limit store: the Postgres `rate_limits` table is fine at this size; check its cleanup, the per-request cost of the check, and the behaviour on database trouble (fail closed on auth, fail open on read-only public pages).
- Responses: `429` with `Retry-After`, same body shape, no information leak; the web shows a translated message.
- Request bodies: Fastify `bodyLimit` per route (small default, larger only for CSV and webhooks), request and connection timeouts, `maxParamLength`, rejection of unknown content types.
- Expensive work gated: the 32 MiB scrypt hash, CSV parsing, report aggregates, exports capped at 10,000 rows; concurrency caps for these.

**Application efficiency**
- Compression (gzip or brotli) on JSON responses, response size of the biggest routes, projections that return unused fields, `ETag` where safe on non-tenant public data.
- Outbound calls: timeout, retry with jitter and a cap, circuit-breaker or backoff on repeated platform failures, respect for platform rate-limit headers (Meta, Google, TikTok, LinkedIn, Snapchat), batching of conversion uploads where the platform allows it.
- Worker and queue: concurrency per job type, priorities (alerts and reminders ahead of bulk sync), singleton keys against duplicate jobs, dead-letter handling, job payloads are ids only, long jobs (WhatsApp history) are chunked and resumable, graceful shutdown finishes or releases jobs.
- Idempotency: every webhook and every outbound send is safe to repeat.
- Memory and CPU: large JSON parsing, streaming for exports and CSV import instead of building whole arrays, no synchronous crypto on the hot path other than the intended scrypt.
- Logging: volume per request, log level in production, no per-row logs in loops, no PII.
- Node and Fastify settings: `trustProxy` set correctly, keep-alive timeouts above Railway's proxy timeout, `closeGraceSeconds` and signal handling, `NODE_ENV=production`, schema serialisation (Fastify serializer) where responses are large.

## S2 · Frontend scan (web, BFF, browser)
- **Bundle:** `next build` route table (first-load JS per route), the biggest client chunks, duplicated libraries, anything imported client-side that only needs the server (Zod schemas, date libraries, message catalogs). Targets to check against: first-load JS under about 200 kB for the main app routes, no route over 300 kB.
- **Server versus client:** components marked `'use client'` that do not need it; data fetching in server components in parallel (`Promise.all`) instead of sequential waterfalls of BFF calls; no client-side fetch for data the page already has.
- **Code splitting:** dynamic import for heavy, rarely used pieces (charts, kanban, wizard, CSV import dialog, rich drawer sections); Radix imports kept to what is used.
- **Lists and tables:** large lists paginated or virtualised, stable keys, no re-render of whole tables on a single cell change, debounced search input, optimistic updates with rollback on the kanban.
- **Polling and live updates:** events and bell polling interval, pause when the tab is hidden, backoff on errors, one poller per tab; BFF `no-store` stays (rule), so efficiency comes from small payloads (`since` cursor), not caching.
- **Assets:** `next/font` or local fonts with `font-display`, preload of the critical font only; SVG icons inlined or sprite; images through `next/image` with sizes; logo files at the right size; no unused CSS (Tailwind purge check); no third-party scripts.
- **Static caching:** `Cache-Control: public, max-age=31536000, immutable` on hashed `_next/static` assets and fonts; HTML and every tenant response stay `no-store`/`private`; compression on at the edge.
- **i18n:** only the active locale's messages are sent to the browser; message files split per module as the convention says.
- **Core Web Vitals:** Lighthouse (mobile and desktop) on staging for sign-in, Overview, Leads, Inbox, Integrations hub: LCP, INP, CLS, TBT, and a note of the top two causes per page. Target: Performance 90+ on sign-in, 80+ on data-heavy pages.
- **Resilience in the browser:** loading skeletons, error boundaries per section, offline or slow-network message, double-submit protection on every mutating button, form state survives a failed submit.
- **Accessibility and SEO basics** (cheap, same Lighthouse run): labels, contrast of the SHARKX palette, focus ring, `noindex` on the app, `robots.txt`, `lang` and `dir` attributes.

## S3 · Platform and operations scan
- **Topology and latency:** web in the Netherlands, api and worker region, database in the US (see the `legal:` commits and the Railway note). Measure round-trip time web to api and api to database on staging; flag cross-region chatter and count database round trips per page. Candidate fix: move the database or the api next to each other. This is likely the single biggest performance item, but the legal pages state the database is in the US (`legal:` commits) and the region decision (F16a C6) is Vansh's. A move is a data migration with its own spec and is never done under F15g; the report records the measured cost and the options only.
- **Sizing and scaling:** CPU and memory per service on staging under a normal page walk; restart policy; one api instance versus two (stateless check: sessions in the database, rate limits in the database, no in-memory state); worker concurrency versus Postgres connections.
- **Deploy safety:** pre-deploy migration step, healthcheck path and timeout, zero-downtime deploy with overlapping versions (migrations backward compatible for one release), rollback steps written, `master` to `main` promotion rehearsed.
- **Observability:** structured logs searchable by request id; metrics worth having (request rate, error rate, p95 latency, queue depth, oldest pending job, outbox lag, webhook lag, database connections); an external uptime check on `/api/health` and the sign-in page; alert thresholds on queue depth and outbox lag; error tracking via `error_log` plus alert email is the current baseline.
- **Backups and recovery:** retention, restore time measured in the F15.6 drill, point-in-time recovery availability, offsite dump (a PRD Extra, only noted).
- **Network and edge:** HTTP/2 or 3, TLS, gzip or brotli, a CDN for static assets (note only; no CDN setup in this spec), WAF and bot protection (note only), DNS TTLs, DDoS posture of the platform.
- **Cost:** services that can scale down, log retention cost, Postgres size growth, email volume against the Resend plan, Meta and Google API quotas against expected volume.
- **Dependencies and maintenance:** `pnpm outdated` and unused-dependency check (`npx knip` or `npx depcheck`, run from a scratch copy), Node and Postgres version policy, and a monthly update routine.

## S4 · Rank, fix, backlog
- Merge findings from S1–S3 into `docs/optimization/optimization-report.md`: summary, a table sorted by impact then effort, and a "do before go-live" list.
- **Do before go-live (fixed under this spec, each as `F15g: <what>` with a test or a before and after number):** missing index on a hot query; any unbounded public route or list; a table with no cleanup that will grow without limit (a bounded cleanup in the existing `prune()` job only; no retention policy or tooling); wrong proxy or IP trust; missing request body limits and timeouts; pool settings that exhaust Postgres.
- **Backlog (post go-live, dated, owner named):** everything else, grouped as Quick wins, Medium, Large. Items that change behaviour are filed as PRD Extras and wait for Vansh.
- Short one-page summary for SHARKX in handover: what was checked, what was fixed, what is planned.
- Re-run the key plans and the Lighthouse pages after the fixes; add the after numbers to the report.

## Acceptance criteria
- [ ] Backend scanned: indexing and query plans, pagination, pooling, retention, rate-limit table, body limits and timeouts, outbound retries, worker settings.
- [ ] Frontend scanned: bundle report, server versus client split, code splitting, polling, assets and caching headers, Lighthouse on the five main pages.
- [ ] Platform scanned: region latency, sizing, deploy safety, observability, backups, cost.
- [ ] Report `docs/optimization/optimization-report.md` lists every finding with evidence, impact, effort, owner and decision.
- [ ] All "do before go-live" items fixed with a test or measurement; the rest in a dated backlog.
- [ ] `node scripts/verify.mjs --all` passes after the fixes; F15a isolation suite still green.

## Data model / API / job changes
Possible and expected: new indexes and cleanup jobs from findings. Each migration follows the single lane (CLAUDE.md): `db:generate` after `git pull --rebase`, pushed the same day, never edit a pushed migration, never run `db:migrate` against production from a laptop. Schema owner is Alex; John tells him before any query change in `api/`.

## Files touched
- New: `docs/optimization/` (report, scale script notes), a throwaway script to scale seed data (kept in `scripts/`, never run against staging or production).
- Edited as the findings require: `api/src/**` (indexes, limits, pool), `api/src/db/migrations/**` (new files only), `web/next.config.ts`, `web/src/**`, `api/railway*.json`, `web/railway.json`, `docs/HANDOVER.md`.

## Dependencies
F15a and F9b (all routes and connectors exist), staging running with seed data (F15c), coverage work from [F15f](F15f-test-coverage.md) so fixes are tested. Staging must be up from F15c (recorded in ORDER and `plan-data.js`); S3 timings on staging run on D23. Runs in parallel with [F15e](F15e-security-audit-scans.md); the rate-limit table here and the abuse checks there share findings (R1-01, R1-02, R1-09, R1-10), so keep one ticket per issue.

## Edge cases
- A fix needs a schema change late in the window: ship the index in its own migration commit and skip anything riskier until after go-live.
- Staging is much smaller than production will be: scale the data in a scratch database for plans; say so in the report.
- A suggested optimization conflicts with a project rule (tenant caching, new dependency, new feature): record it as rejected with the rule that blocks it.

## Out of scope
Load and stress testing, capacity planning beyond a rough estimate, rewriting modules, changing frameworks or hosting provider, CDN or WAF setup, read replicas, table partitioning work (noted only), the PRD Extras.

## Test plan
- A before and after `EXPLAIN` or timing for every index and query fix.
- Rate-limit fixes: a test that the N+1th request gets `429` with `Retry-After`.
- Bundle or Lighthouse fix: before and after number in the report.
- Full gate at the end: `node scripts/verify.mjs --all` and, once F15f exists, `--coverage`.
