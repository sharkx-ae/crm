# F6x · Google Ads metrics sync and Ads performance screen
Owner: B (John) · full stack (web + api + db + tests) · Days after D23 (Extra, scheduled by Vansh) · Release none · Tracker: F6x.1, F6x.2, F6x.3 (ids proposed, not yet in STATUS.md) · PRD: not in the PRD (Extra; see "Approval gate")

> **DRAFT. Not approved.** CLAUDE.md: anything not in the PRD is an Extra, ask first, and only after F1–F15 are done. PRD Extras list "Cost per SQL" as needing a written change order because ad spend is out of SOW scope. This spec reads Google Ads numbers; it never creates or edits campaigns, budgets or bids. Vansh must approve it, and decide whether a change order is needed, before any build. The ids above need his OK too.

## Conflicts with existing decisions (found in review)
- **F6 "Out of scope" lists "spend data"** and ARCHITECTURE §integrations says Google uses the Data Manager API with **no developer token**. This spec reverses both: it needs a written decision from Vansh and an update of F6 and ARCHITECTURE when approved.
- F6 decision D-G1 (user types the 10-digit customer id because there is no pick-list without the Ads API) stays; this spec does not add an account picker.
- Design gaps from review are resolved in this draft: tables split (metrics vs segments), account time zone used for Ads numbers, routes follow the Reports module pattern, spend and cost hidden from clients by default (still Vansh's call).
- **Field names are from memory, not checked against the live Google Ads API reference.** First build task: validate every GAQL field and resource (including `lead_form_submission_data`, `historical_*` quality fields and video quartile rates) with a test call in a Google Ads test account; drop or rename what the API rejects.

## Approval gate (answer before building)
1. Is read-only Ads reporting accepted as an Extra, or does the SOW need a change order (spend is a "no ad spend" item)?
2. Who owns the Google Ads developer token (a SHARKX manager/MCC account)? Basic access needs a Google review, which can take days.
3. Is the `adwords` scope added to the OAuth verification already planned in F16d? (Sensitive scope; the app stays in Testing mode, 100 users, until verified.)

## Goal
A manager or client user opens an **Ads** screen in a project and sees every Google Ads metric for the connected account (spend, clicks, conversions, cost per lead and more), by day, campaign and lead form, next to the CRM lead quality numbers.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Ads scope, developer token, re-consent, health | F6x.1 | 1 d |
| S2 | Metrics sync job (GAQL → daily tables) | F6x.2 | 2 d |
| S3 | Ads performance screen (KPIs, trend, tables, CRM join) | F6x.3 | 2 d |

## Shared by all sub-features
- **Tables (new, tenant, `modules/integrations/google/metrics-schema.ts`, migration in the single lane):**
  - `google_ads_campaigns` (project_id, customer_id, campaign_id, name, status, channel_type, updated_at). Unique (project_id, campaign_id).
  - `google_ads_metrics_daily` (project_id, customer_id, date, level `campaign | ad_group | ad | keyword | lead_form_asset`, entity_id, entity_name, plus the metric columns below). Unique (project_id, level, entity_id, date).
  - `google_ads_segments_daily` (project_id, customer_id, date, campaign_id, dimension `device | network | geo | day_of_week | hour`, value, plus delivery and conversion metrics only). Unique (project_id, campaign_id, date, dimension, value). Dates are the Ads account's own days (its IANA time zone is stored on the integration and read each run); the Ads screen uses them as is and says so in its footer, so they match the Google Ads UI. Only the Ads-vs-CRM join converts CRM timestamps into the account time zone.
  - `google_ads_sync_runs` (project_id, started_at, finished_at, range, rows, status, error_code). No PII.
  - Every table declares `client_access` (ARCHITECTURE §4): **client sees aggregates only** (no keyword search terms, no raw error text). RLS by `project_id`; reads through `withTenant()`, the job writes through `withSystem(projectId)`.
- **Metric set (all stored; money in micros → decimal `numeric(18,6)` in the account currency; also store `currency`):**
  - Delivery: impressions, clicks, interactions, ctr, average_cpc, average_cpm, cost, invalid_clicks.
  - Conversions: conversions, conversions_value, all_conversions, all_conversions_value, view_through_conversions, cost_per_conversion, conversion_rate, value_per_conversion, cross_device_conversions.
  - Auction: search_impression_share, search_top_impression_share, search_absolute_top_impression_share, search_budget_lost_impression_share, search_rank_lost_impression_share, content_impression_share.
  - Video (YouTube / Demand Gen): video_views, video_view_rate, average_cpv, video_quartile_p25/50/75/100_rate, engagements, engagement_rate.
  - Quality (keyword level): historical_quality_score, historical_creative_quality_score, historical_landing_page_quality_score, historical_search_predicted_ctr.
  - Lead forms: `lead_form_submission_data` counts and `ad_group_ad_asset_view` lead-form asset metrics (leads from Google vs leads in the CRM).
  - Segments (in `google_ads_segments_daily`, per campaign): device, ad_network_type, geo (country, region, city), day_of_week, hour.
- **Permissions:** new actions `ads.read` (manager, super_admin, client for its own project) and `ads.sync` (manager, super_admin only). **Decision (draft default, Vansh to confirm):** the client role sees delivery and lead-quality columns only (impressions, clicks, CTR, conversions, leads, MQL, SQL); spend, CPC and every cost-per-X stay manager and super admin only.
- **Audit:** `ads.sync_requested`, `ads.sync_completed`, `ads.scope_granted`. Automatic nightly runs write `ads.sync_completed` with `actor=system`.
- **Routes (api):** follow the Reports pattern (`modules/<x>/routes.ts` via `defineRoute`, registered in `app.ts`, project passed as `projectId` in the query, `access: 'session'`, rate-limited): `GET /ads/summary`, `GET /ads/campaigns`, `GET /ads/timeseries` (query `projectId`, `range` 7|30|90, `metric`), `GET /ads/segments`, `POST /ads/sync` (body `projectId`). Module `api/src/modules/ads/` (service, routes, index) reads the tables; `integrations/google/` only syncs. Zod schemas in `api/src/contracts/ads.ts` (own `contracts:` commit, then `node scripts/sync-contracts.mjs`, tell Alex).
- **Strings:** `messages/en/ads.json` (AR/FR at the freeze). No hard-coded strings.
- **Files:** `api/src/modules/integrations/google/{ads-client,ads-queries,metrics-sync,metrics-service,metrics-schema}.ts`, `api/src/contracts/ads.ts`, worker job `google-ads-sync` registered in `worker/registry.ts` (Alex's module: tell him, separate commit), `web/src/app/[locale]/(app)/p/[projectId]/ads/*`, `web/messages/en/ads.json`, fixtures `api/tests/fixtures/google-ads/*`.

## S1 · Ads scope, developer token, re-consent, health
**Person story:** As a manager, I can reconnect Google once and grant read access to Ads data so that metrics start flowing without anyone editing code.
**Screens (web):** in the existing Google connect dialog (F14b/F6) add stage "Allow Ads reporting". A banner on the Ads screen when the grant lacks the scope: "Reconnect Google to see Ads metrics" with one primary button. States: not granted, granted, token revoked, developer token missing (manager only).
**Server Actions → api routes:**
- `SCOPES` in `oauth.ts` gains `https://www.googleapis.com/auth/adwords`; `include_granted_scopes` already set. Existing connections keep working for leads and conversions; they just show "reconnect for metrics" until re-consented. The granted scope list is read from the token response and stored on the integration (`grantedScopes`).
- Env (via `lib/env.ts` only): `GOOGLE_ADS_DEVELOPER_TOKEN`, optional `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (the MCC), both required only when the job is enabled. Release flag `ads_metrics_enabled` per project.
- Customer id is already captured (F6, 10 digits). Reuse it; no new picker.
**Rules:** tokens stay AES-256-GCM encrypted; developer token never leaves the api; no token or customer id in logs.
**Errors:** `ads_scope_missing` → reconnect banner; `ads_developer_token_missing` → "Ads reporting is not set up yet, contact SHARKX"; `ads_account_denied` (customer not under the signed-in user or MCC) → Broken state with reconnect, as in F5/F6 health.
**Done when:** a connection re-consented with the new scope shows "granted"; one without shows the banner; revoked refresh token marks the integration Broken like F6.
**Tests:** unit on scope detection and env gating; fixture for token response with and without `adwords`.

## S2 · Metrics sync job
**Person story:** As a manager, I can trust the numbers are current without pressing anything, and press "Sync now" when I need them fresh.
**Screens (web):** "Last synced 02:10 · Sync now" line on the Ads screen; the button is a secondary button, disabled while a run is queued. Manager/super_admin only.
**Server Actions → api routes:** `POST /projects/:id/ads/sync` enqueues `google-ads-sync` with `{projectId, range}` (idempotency key = project + date range + hour) and returns 202. Worker job (pg-boss, calls the same service):
1. Refresh access token (existing `refreshAccessToken`).
2. For each level, run a GAQL `googleAds:searchStream` query on `customers/{id}` with headers `developer-token` and `login-customer-id`. Examples: `SELECT campaign.id, campaign.name, campaign.status, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions … FROM campaign WHERE segments.date BETWEEN … `; same pattern for `ad_group`, `ad_group_ad`, `keyword_view`, `geographic_view`, `lead_form_submission_data`.
3. Upsert on the unique key (idempotent, safe to re-run). `cost_micros / 1e6`.
4. Windows: nightly 02:00 UTC cron per enabled project pulls the last 3 days (Google restates recent days); first connect backfills 90 days in 7-day chunks; manual run pulls the chosen 7/30/90 days.
**Rules:** respect Ads API quotas (chunking, retry with backoff on `RESOURCE_EXHAUSTED`, max 1 concurrent run per project); a failed level does not roll back the others (recorded in `google_ads_sync_runs`); the job never writes to Google. `is_test` does not apply: these are platform numbers, not leads.
**Errors:** transient (network, 5xx, quota) → retry with backoff, then `error_log` + rate-limited alert email, no PII; auth errors → mark integration Broken; the screen shows "Sync failed, last good data from <date>" and keeps the old numbers.
**Done when:** a fixture project shows daily rows for every level after a run; a second run changes no row counts; a restated day is overwritten; a revoked token marks Broken; the cron registers once.
**Tests:** unit on GAQL builders and micros conversion; integration against Postgres with recorded `searchStream` fixtures (normal, empty, quota error, partial level failure, restated day); RLS test that project A cannot read project B rows.

## S3 · Ads performance screen
**Person story:** As a manager or client, I can see how Google Ads is performing and how many of those leads became MQL/SQL so that I can judge the channel.
**Screens (web):** route `/[locale]/p/[projectId]/ads`, nav item "Ads" under Reports. Layout follows `skills/yan-crm-brand-guidelines`:
- Header: range tabs 7 / 30 / 90 days (client time zone), currency shown once. Last-synced line.
- **KPI tiles (max 6, light Sora numerals):** Spend, Clicks, Conversions, Cost per conversion, CTR, Impression share. Each shows the change vs the previous period.
- **Trend chart (≤5 series from `chart-theme.json`):** metric picker (spend, clicks, impressions, conversions, CPC, CTR) by day.
- **Campaign table** (Indigo header, mono caps labels): campaign, status, spend, impressions, clicks, CTR, avg CPC, conversions, cost/conv, impression share; sortable; row click opens a drawer with ad groups, keywords and quality scores (manager only).
- **"More metrics" tabs:** Devices, Geography, Network, Video (shown only when the account has video data), Lead forms.
- **Ads vs CRM block:** per campaign, Google conversions vs CRM leads, MQL, SQL, and cost per lead / cost per MQL / cost per SQL (spend ÷ CRM counts). Join key: gclid campaign from lead attribution (existing `attribution`), falling back to campaign name; unmatched rows go to "(unmatched)" and are shown, not hidden. **Needs the approval-gate answer on "cost per SQL".**
- One Spectrum primary button per view: "Reconnect Google" in the banner state, otherwise none (Sync now is secondary).
- States: loading skeleton; empty "No Ads data yet" with the connect link; error with retry; stale data banner; client role sees no keyword or search-term tables.
- RTL: logical properties only; numerals and currency keep their direction inside RTL (`dir="ltr"` spans); charts mirror axes check at the AR pass.
**Server Actions → api routes:** reads through `/ads/*` GETs above via `web/src/lib/api`; `can('ads.read')` on every route; the sync button calls S2's POST.
**Rules:** no caching of tenant data (no `use cache`/fetch cache); empty-vs-zero distinguished (no data ≠ 0 spend); percentages computed server-side from summed numerators and denominators, never averaged across days.
**Errors:** `forbidden` → 404-style not found for other tenants; `ads_not_connected` → empty state.
**Done when:** (acceptance criteria for approval)
- [ ] Re-consent with the `adwords` scope works; unconnected or revoked states are clear.
- [ ] Nightly job and "Sync now" load all metrics listed above into the daily tables, idempotently.
- [ ] Ads screen shows the six KPIs, trend, campaign table and the extra tabs for 7/30/90 days, matching the Google Ads UI for the same dates and time zone within rounding.
- [ ] Ads vs CRM block shows leads, MQL, SQL and cost ratios per campaign, with unmatched rows visible.
- [ ] Client role sees only aggregates for its own project; RLS blocks cross-tenant reads.
- [ ] Strings in the catalog, RTL checked, `node scripts/verify.mjs` passes, no new dependency (use `fetch`, as in `oauth.ts`).
**Tests:** unit on rate maths and the CRM join; component tests for empty/stale/error; one Playwright path: seeded project → open Ads → switch range → sort table → open drawer; manual check against a real account once SHARKX gives access and the developer token is approved.

## Dependencies
F6 (connect, customer id), F11b (Google OAuth grant), F13a/F13b (reports shell, attribution), F14b (wizard stage), F1d (queue), F16d (OAuth verification). Developer token approval is external and can block the live test; build on fixtures first.

## Edge cases
- Account under an MCC: `login-customer-id` required; wrong one → `ads_account_denied`.
- Account currency or time zone changes: store currency per row; the sync reads the account time zone each run.
- Campaigns deleted/paused in Google: rows kept, status shown.
- Metrics Google restates (conversion lag): the 3-day nightly window and the 90-day manual window overwrite; the screen footer says "recent days can change".
- Performance Max and Demand Gen report fewer segments; unsupported queries are skipped and recorded, not failed.
- Same Ads account connected to two projects: rows are per project; no cross-reads.

## Out of scope
Creating or editing campaigns, budgets, bids or ads; offline conversion import via the Ads API; YouTube Analytics, GA4 and Search Console (separate scopes, separate specs if wanted); scheduled report emails; CSV export of Ads data; automated rules or alerts on spend; multi-currency conversion between accounts.

## Test plan
Fixture tests for each GAQL level and failure mode, RLS and client-projection tests, idempotent re-run, worker cron registration test, one e2e path, and a manual comparison with the Google Ads UI on a real account for a 7-day and a 30-day range.
