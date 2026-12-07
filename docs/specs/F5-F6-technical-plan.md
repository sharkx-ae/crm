# F5 + F6 · Technical plan: Meta Lead Ads and Google lead forms, in two phases

Written 2026-11-28 against `master` (F3a, F4a, F7, F14b already in) · Inputs: CLAUDE.md, [F5](F5-meta-lead-ads.md), [F6](F6-google.md), PRD F5/F6/F14, ARCHITECTURE §4, §5, §7, CONTRACTS §3–§6, and the repo.
Rules this plan keeps: no new dependency (`fetch` + Node `crypto`); web (no DB) → api route → service → db; tenant data only through `withTenant` / `withSystem`; every mutation `can()` + one audit row; webhooks verify → store → 200 → queue; no PII, tokens or lead answers in logs, alerts or error text; no ad spend, no campaign management.

Owners follow the two specs: **F6 = John (D13)**, **F5 = Alex (D15–16)**. The shared pieces (§2, §3) are Alex's and land first. One person can build both; the split only says who reviews what.

## 0 · What "Phase 1" and "Phase 2" mean here

Both features have the same shape in the PRD: *"verified with fixtures and the platform's test tool; live on approval / with real forms"*. The plan turns that sentence into two phases so the code is finished before the outside world is ready.

| | **Phase 1 · Build and prove (no outside gate)** | **Phase 2 · Go live (needs access we do not own yet)** |
|---|---|---|
| Goal | Everything works end to end on recorded payloads and each platform's own test tool. Hub card: **Test mode** ribbon (`release: fixture`). | Real forms deliver real leads for real clients. Hub badge: **Live**. |
| Meta (F5) | OAuth connect, Page + form pick, signed `leadgen` webhook → Graph retrieve → `ingestLead`, token sealing, expiry warning, reconnect. Runs against the app in **dev mode** with the Lead Ads Testing Tool, and against fixtures. Only people with a role on the Meta app can connect. | App Review approved for the lead permissions, app switched to **Live**, then any Page admin of any client can connect. Prove with one real ad. |
| Google (F6) | Google OAuth, webhook receiver with key check, form discovery, mapping, health, reconnect. Runs on fixtures and on Google's "Send test data" button. | A real Google Ads lead form on a real client account (Search, YouTube, Demand Gen) and, if SHARKX supplies it, a developer token for account/form listing (§8, decision D-G1). |
| Access needed | None beyond our own Meta app (F3a) and a Google Cloud OAuth client. | Meta App Review (lead retrieval), SHARKX business verification, a client's Page admin, a Google Ads admin on the client account. |
| Exit test | Fixture suite green; Meta testing-tool lead visible ≤30 s; Google test payload visible ≤30 s. | One real lead per platform lands with source, campaign and answers; hub shows Live; health survives a token-expiry drill. |
| Code change at the flip | none: **only** the registry `release` value and env vars | |

The flip is deliberately tiny: `release: 'fixture'` → `'live'` in `hub/registry.ts`, plus production env vars. No code path differs between phases, so Phase 2 never needs a rebuild.

## 1 · Current state vs target

| Item | Exists | Action |
|---|---|---|
| `POST /webhooks/meta` (raw body, `X-Hub-Signature-256`, store, queue) | yes (F3a). Stores every `object`; nothing reads `page` events | F5 adds a `page`/`leadgen` handler behind it (§4.3). No change to the route |
| `webhook.process` queue | slot exists, **no handler** (`worker/registry.ts`: F3b) | Add one dispatcher: routes by `webhook_events.provider` + payload `object` to the right module. F3b and F5 both register into it (§3.2) |
| `webhook_events` (unique `(provider, external_id)`) | yes | Reuse. `provider` = `meta` (F5, shared with WhatsApp) and `google` (F6). No schema change |
| `lib/crypto` `sealToken` / `openToken`, keyring, `hmacSha256` | yes (F3a) | Reuse for Meta Page tokens and Google refresh tokens |
| `integrations`, `integration_tokens (account_ref)`, `lead_forms` | yes | Reuse. No new table (§3.1) |
| Hub registry: `awaiting('meta')`, `awaiting('google')` | yes, Connect disabled | Replace both with real adapters (§5, §6) |
| Wizard step kinds `oauth`, `select`, `mapping` | contract + UI exist (F14b) | Reuse; Meta and Google supply the choices (§3.3) |
| `listChoices` / `saveChoices` | contract types exist (`choice.kind`: account, page, form, number) | Implement for `meta` and `google` |
| `ingestLead` (idempotent on `(project, source, externalId)`, uses the form's saved mapping) | yes (F4a) | Call it; never write leads directly |
| `saveFormMapping` | yes (F4a) | The wizard's mapping step calls it |
| `integration.health` queue + `health()` per adapter | slot, no handler (F14a) | Each adapter exposes `health()`; F14a calls it (§7) |
| Google env vars, `/oauth/:platform/callback`, `/webhooks/google` | no | New (§3.4, §6) |
| `tests/fixtures/{meta,google}/` | no | New (§9) |

## 2 · Contract changes (one `contracts:` commit, tell the other dev first)

All additive. After it: `node scripts/sync-contracts.mjs`.

- `audit.ts` · `knownAuditActions` += `integration.reconnected`, `integration.choices_saved`. Already present and reused: `integration.connected`, `integration.connect_started`, `form.mapping_saved`.
- `hub.ts` · `startConnectResponse` gains `oauthUrl: z.url().optional()` (present for `meta` and `google`; this response is the one place it is returned, like the website key).
- `functions.ts` · `choice.kind` already covers `account | page | form`; no change.
- No change to `ingestLeadInput`. Meta's `ad_id` goes in `attribution.adId` (already allowed); Google's `gclid` in `attribution.gclid`.

## 3 · Shared by both features (build once, first)

### 3.1 Data (no new table, no migration)

| Need | Where | Note |
|---|---|---|
| One connection per client per platform | `integrations (project_id, 'meta' \| 'google')` | exists |
| Meta Page token, one per Page | `integration_tokens`, `account_ref` = Page id, `enc_value` sealed, `expires_at` | exists |
| Google refresh token | `integration_tokens`, `account_ref` = `oauth`, sealed | exists |
| The forms a client chose | `lead_forms (integration_id, external_form_id, name, mapping)` | exists; `external_form_id` is globally unique, which Meta and Google ids are |
| Google webhook key (shown to the client's Google Ads admin) | the sealed key in `integration_tokens` (`account_ref` = `webhook-key`) so it can be shown again; its **hash** in one `lead_forms` row per connection (`external_form_id` = `gk:<sha256>`), which is how the public webhook finds the client | **No migration.** `integration_tokens` is readable per project only, so a lookup by key alone cannot use it; `lead_forms` already has the public key-lookup policy (F7). The key row is never listed as a form |

RLS is unchanged: `integration_tokens` stays system-only, `lead_forms` stays client-writable on its own client. No new tenant table, so no new `client_access` row.

### 3.2 Webhook dispatcher (`worker/jobs/webhook-process.ts`)

`webhook.process` payload is `{ webhookEventId }`. The handler loads the row, then:

| `provider` | payload | goes to |
|---|---|---|
| `meta` | `object = 'whatsapp_business_account'` | F3b (not this plan) |
| `meta` | `object = 'page'`, `changes[].field = 'leadgen'` | F5 `processLeadgen` |
| `google` | any | F6 `processGoogleLead` |

Rules: set `processed_at` only after every item succeeded; on a permanent miss (§4.3, §6.3) set `webhook_events.error` and mark processed so it is not retried forever; on a transient error throw (the queue retries 5×, backoff). The dispatcher registers handlers in a small map, so F3b and F5 never edit each other's file.

### 3.3 Wizard backing (`modules/integrations/hub/service.ts`)

`startConnect(platform, projectId)` for `meta` and `google`: needs `integration.manage`; creates the `integrations` row (`status: not_connected`) if missing; builds a signed `state` (random, sha256 stored with 10-minute expiry in `auth_tokens`-style storage or an HMAC of `{projectId, userId, nonce, exp}`; **HMAC, no storage**) and returns `oauthUrl`. `listChoices` and `saveChoices` dispatch to the adapter. Audit: `integration.connect_started` here, `integration.connected` / `integration.reconnected` in the callback, `integration.choices_saved` on save. Audit meta carries platform and counts only, never account names, ids or tokens.

### 3.4 OAuth callback (`GET /oauth/:platform/callback`, public)

Validates `state` (HMAC, expiry) → exchanges the `code` → seals the token(s) → stores → redirects to `/p/<projectId>/integrations?connected=<platform>` on the web origin. Failure or denied → redirect with `?error=<reason>`, nothing stored, wizard returns to its first step (F14b edge case). The code, token and `state` never appear in a log or an audit row.

### 3.5 Env (read only through `lib/env.ts`)

api + worker: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (both required together, like the Meta pair). Meta variables already exist (F3a): add `META_LOGIN_CONFIG_ID` only if Facebook Login for Business is used (§8 D-M1). Missing → Connect stays disabled with reason `awaiting` (registry `connectEnabled`), exactly like WhatsApp today. `.env.example` documents each.

## 4 · F5 · Meta Lead Ads (Alex)

Meta facts below are from Meta's public docs as I know them; **items marked ⚑ must be re-checked against the current Graph docs on the day, as F3a did** (Graph version is `META_GRAPH_VERSION`).

### 4.1 S1 · Connect, Page and form selection (F5.1)

**Person story:** As a client user or manager, I click Connect on the Meta card, sign in to Facebook, pick the Page and the lead forms to import, check the field mapping, and see health.
**Wizard steps:** `oauth` → `select` (Page, then forms) → `mapping` (per form).
**Flow:**
1. `oauthUrl` = Facebook Login dialog for our app with scopes `pages_show_list`, `pages_manage_metadata`, `leads_retrieval`, `pages_read_engagement` ⚑, `business_management` only if the Pages are owned by a Business ⚑.
2. Callback: exchange code → short-lived user token → **long-lived user token** (`fb_exchange_token`) → `GET /me/accounts` returns each Page with its **Page access token**. Page tokens derived from a long-lived user token do not expire ⚑; the user token's data-access expiry (about 90 days) is what we track (§4.4).
3. Seal and store one `integration_tokens` row per Page the person can use; never store the user token (we only need Page tokens).
4. `listChoices`: kind `page` → the connected Pages (id, name). After a Page is chosen: kind `form` → `GET /{page_id}/leadgen_forms` (id, name, status). Only `ACTIVE` forms are offered.
5. `saveChoices`: Page id first, then form ids. For the Page: `POST /{page_id}/subscribed_apps?subscribed_fields=leadgen` with its Page token (this is what makes Meta call our webhook). For each form: upsert `lead_forms` (`external_form_id` = form id, name). `integrations.account_label` = Page name; `status` = `connected`.
6. Mapping step: the form's questions come from `GET /{form_id}?fields=questions` (field keys + labels); defaults: `full_name`→name, `phone_number`→phone, `email`→email, everything else→custom. Saved through `saveFormMapping`.

**Rules:** one Meta connection per client; reconnecting keeps the chosen forms (matched by form id) and writes `integration.reconnected`. The person must be admin of the Page: a 403/permission error from Graph becomes `INTEGRATION_ERROR` `details.reason = 'page_role_missing'`, shown in plain words (F14b edge case). A form already used by another client → `CONFLICT` `details.reason = 'form_taken'` (the `lead_forms` unique key).
**Permissions:** `integration.manage` on the project (all three roles; a client only its own).
**Errors:** `not_configured`, `denied`, `code_expired`, `page_role_missing`, `form_taken`, `graph_unavailable` (same `reasons.*` pattern as WhatsApp).
**Done when:** the PRD line "Connect via Facebook login: choose Page and lead forms; health shown."

### 4.2 S2 · Leadgen webhook and retrieval (F5.2)

**Receiver:** unchanged (F3a). It verifies the signature, stores, queues, answers 200.
**Processing (`processLeadgen`, in the worker):**
1. For each `entry[].changes[]` with `field = 'leadgen'`: read `leadgen_id`, `page_id`, `form_id`, `ad_id`, `created_time`.
2. Route: `lead_forms.external_form_id = form_id` → `project_id`; no fallback by Page (the token table cannot be read before the project is known). No match (form not chosen) → mark the event processed with `error = 'unrouted'` (one `error_log` fingerprint per Page, not per lead).
3. Retrieve: `GET /{leadgen_id}?fields=created_time,ad_id,adset_id,campaign_id,campaign_name,form_id,field_data,is_organic` with the Page token (`openToken`). Time-out 10 s.
4. Map `field_data[{name, values[]}]` to `answers` (`values` joined with `, `); call `ingestLead({ projectId, source: 'meta', externalId: leadgen_id, formId: form_id, campaign: campaign_name, answers, attribution: { adId: ad_id }, receivedAt: created_time, isTest })` inside `withSystem(projectId)`.
5. Set `integrations.last_data_at`; `emitChange` is already done by `ingestLead`.

**Targets:** lead visible ≤30 s after submit (PRD): webhook 200 in <1 s, job picked up within seconds, one Graph call, one insert.
**Idempotency:** `externalId = leadgen_id`; a duplicate event, a Meta retry and a re-queued job all land on the same lead.
**Edge cases (from the spec):** lead deleted or expired before retrieval (Graph error 100 / 33 ⚑) → processed with `error = 'lead_gone'`, no retry; form not mapped yet → answers kept as custom and shown unmapped, mapped on save; Page access revoked (OAuth error 190 ⚑) → `integrations.status = broken`, `note = 'page_access'`, one bell alert, retry stops until reconnect; testing-tool lead → `isTest: true` (§4.5).
**Done when:** the PRD line "New lead via webhook → retrieve → ingest ≤30 s; fields mapped per form."

### 4.3 S3 · Token encryption, expiry, reconnect (F5.3)

- Page tokens sealed with AES-256-GCM through `sealToken`, aad = `integration_id:account_ref`; the keyring supports rotation (F3a). Nothing is logged.
- **Expiry:** `debug_token` on the stored user-token data gives `expires_at` / `data_access_expires_at` ⚑. We store the earliest as `integration_tokens.expires_at`. The daily check (and `health()`, §7) marks `needs_attention` with note `expires_in_<n>_days` when ≤**5 days** remain (PRD: warned ≥5 days ahead; I use a 7-day window so the warning exists for at least 5 days of working time).
- **One-click reconnect:** the hub Reconnect button runs `startConnect` again; the callback refreshes the tokens and keeps `lead_forms`. No data loss.
- Disconnect was out of scope here (not in the PRD). Meta disconnect and the smoother connect flow were added later as an Extra: see [L6](L6-meta-disconnect-and-connect-flow.md).
**Done when:** the PRD line "Tokens encrypted; expiry warned ≥5 days ahead; one-click reconnect."

### 4.4 S4 · Dev-mode testing and fixtures (F5.4)

- **Phase 1 live check:** with the Meta app in dev mode, a Page admin who also has a role on the app connects, and Meta's **Lead Ads Testing Tool** submits a test lead; it must appear ≤30 s.
- Testing-tool leads carry dummy values (`<test lead: dummy data for …>` ⚑); `isTest = true` when every answer value starts with that marker. Test leads are excluded from reports, exports and conversion feedback by the existing `is_test` rule.
- **Fixtures** (`api/tests/fixtures/meta/`): `leadgen-webhook.json`, `leadgen-webhook-batch.json` (two entries), `graph-lead.json`, `graph-lead-test.json`, `graph-forms.json`, `graph-form-questions.json`, `graph-error-deleted.json`, `graph-error-token.json`, `graph-debug-token.json`. Recorded shapes, no real names.
**Done when:** the PRD line "Verified with Meta's lead testing tool (dev mode) and fixtures; live on approval."

### 4.5 Phase 2 for Meta (go-live checklist, no code)

1. Submit **App Review** for `leads_retrieval`, `pages_manage_metadata`, `pages_show_list` (screen recording per permission); target = end of D12 per the F5 spec, so approval lands during D15–16.
2. SHARKX business verification done (already a F3a dependency).
3. Switch the app to Live; set `release: 'live'` in the registry.
4. Prove with one real ad on one client, then confirm the expiry warning on a staging token with a forged near date.
Until approval the hub card keeps its **Test mode** ribbon and a connect attempt by a non-role user fails with `denied` and a plain-words message.

## 5 · F6 · Google lead forms (John)

### 5.1 What is different from Meta (and why)

Google gives a **push** webhook with a shared key and no retrieval call, so there is no "fetch the lead" step. Listing a client's Ads accounts and lead forms through an API needs the **Google Ads API and a developer token**, which this project deliberately does not have (ARCHITECTURE §7: Data Manager only, no developer token). So the wizard cannot offer a pick-list in Phase 1. See decision D-G1; the plan below is the no-developer-token version.

### 5.2 S1 · Connect Google, account and forms (F6.1)

**Person story:** As a client user or manager, I connect the Google account, say which Ads account the forms belong to, and copy the webhook URL and key into each lead form in Google Ads.
**Wizard steps:** `oauth` → `select` → `mapping`.
**Flow:**
1. `oauthUrl` = Google consent for our OAuth client, scopes `openid email` (to show whose account it is) and `https://www.googleapis.com/auth/datamanager` (the Data Manager scope F11b needs, so the same grant is reused: one consent, as F6 says). `access_type=offline`, `prompt=consent` so a refresh token is always returned.
2. Callback: exchange code → seal the **refresh token** (`integration_tokens`, `account_ref = 'oauth'`); store the Google account email as `integrations.account_label`. Access tokens are never stored.
3. `select` step: the person types the **Ads customer ID** (10 digits, dashes allowed, stored as digits only), shown in the hub as `account_label` = `<email> · <customer id>`. Form choices are not listed (no Ads API): the step shows the **webhook URL** `https://<api>/webhooks/google` and the **webhook key** (generated here: `randomToken()`, shown once and again on reconnect), with plain-words copy instructions per form type (Search, YouTube, Demand Gen).
4. Forms appear on their own: the first lead from a form creates its `lead_forms` row (§5.3). The mapping step lists forms that have received at least one lead (Google's test-data button gives the first one at once).
**Rules:** one Google connection per client; the key is per **connection** (one URL + key to paste into every form of that client), a deliberate change from the F6 spec's "per-form" because forms are unknown until a lead arrives; revoking = reconnect, which issues a new key and invalidates the old one. `integration.manage` on the project.
**Errors:** `not_configured`, `denied`, `code_expired`, `ads_role_missing` (explain: the person must be Google Ads admin on the account to add a webhook to a form), `graph`-style failure → `google_unavailable`.
**Done when:** the PRD line "Connect Google account; choose Ads account and lead forms (Search, YouTube, Demand Gen)." (see D-G1 for the Phase 2 listing).

### 5.3 S2 · Lead-form webhook receiver (F6.2)

**Route:** `POST /webhooks/google` (public, owner Alex's `routes/webhooks`; John writes the module). JSON only, 1 MiB.
**Order (house rule):** read raw body → **verify the key** → store raw event → 200 → queue.
1. Parse just enough to read `google_key` ⚑ from the body (Google puts the key in the payload, not in a header). Compute `sha256(key)` and look up the `lead_forms` row with `external_form_id = 'gk:<hash>'` (lookup is by hash, so no secret comparison is needed).
2. No key, wrong key → **401, nothing stored**, counted in the same rejected-request throttle as the Meta webhook (20 per address per 10 min, then 429 before the body is read).
3. Found → `storeWebhook('google', raw, payload)` with `external_id = sha256:<hex of body>`; set `webhook_events.project_id` from the integration; enqueue `webhook.process` with `singletonKey = webhookEventId`; answer 200 (an empty body).
4. A queue failure answers 500 so Google retries; a duplicate already processed is not queued again (same rule as F3a).

**Processing (`processGoogleLead`):** payload fields ⚑: `lead_id`, `form_id`, `campaign_id`, `gcl_id`, `is_test`, `api_version`, `user_column_data[{column_id, column_name, string_value}]`.
- First lead of a `form_id` → create the `lead_forms` row (`external_form_id = form_id`, name `Google form <last 4 of id>`; mapping defaults from `column_id`: `FULL_NAME`→name, `EMAIL`→email, `PHONE_NUMBER`→phone, everything else→custom).
- `ingestLead({ projectId, source: 'google', externalId: lead_id, formId: form_id, campaign: campaign_id, answers: {column_name: string_value}, attribution: { gclid: gcl_id }, receivedAt, isTest: is_test })`.
- `source` is `google` for every form until D-G2 is decided (the contract also has `youtube`).
- A lead **without gclid** is ingested normally; conversion feedback skips Google later (F11b rule).
**Targets:** webhook 200 in <1 s; lead visible ≤30 s.
**Done when:** the PRD line "Lead-form webhook (key-verified) → ingest; fields mapped per form."

### 5.4 S3 · Mapping, health, reconnect, fixtures (F6.3)

- **Mapping:** the same step and component as Meta, `saveFormMapping`; a lead from an unmapped form keeps its answers as custom and is re-mapped when the person saves.
- **Health** (as F5): `connected` when the refresh token still works (token refresh call returns an access token) **and** a lead or test payload was seen; `needs_attention` when no lead for 14 days on a connected account ⚑ (value to confirm with SHARKX); `broken` when the refresh returns `invalid_grant` (revoked) → note `google_access`, one bell alert, reconnect fixes it.
- **Reconnect:** one click, new consent, new refresh token; **issues a new webhook key**, so the hub tells the person to paste the new key into their forms (plain-words note).
- **Fixtures** (`api/tests/fixtures/google/`): `lead-search.json`, `lead-youtube.json`, `lead-demand-gen.json`, `lead-test.json` (`is_test: true`), `lead-no-gclid.json`, `lead-wrong-key.json`, `lead-duplicate.json`, `token-ok.json`, `token-revoked.json`.
**Done when:** the PRD line "Health and reconnect as F5; fixture-tested, live with real forms."

### 5.5 Phase 2 for Google (go-live checklist)

1. A Google Ads admin on the client account adds the webhook URL and key to a real lead form of each type (Search, YouTube, Demand Gen) and submits a test, then a real, lead.
2. Registry `release` → `'live'` after the first real lead of each type lands.
3. **Optional upgrade (D-G1):** if SHARKX provides a Google Ads **developer token**, add `listAccessibleCustomers` + a GAQL query for lead-form assets so the wizard becomes a real pick-list. Code lives behind one function (`listGoogleForms`); the webhook path does not change.

## 6 · Hub, wizard and registry changes (both phases)

| File | Change |
|---|---|
| `hub/registry.ts` | Replace `awaiting('meta', …)` / `awaiting('google', …)` with real adapters: `steps` `oauth → select → mapping`, `connectEnabled` = env configured, `release: 'fixture'` in Phase 1, `'live'` in Phase 2 |
| `hub/service.ts` | `startConnect` returns `oauthUrl`; `listChoices` / `saveChoices` dispatch to `modules/integrations/{meta,google}` |
| `web/src/components/integrations/*` (John, reuse) | Wizard renders the `oauth` step as a button that opens `oauthUrl` in the same tab (redirect flow, no popup); Google's `select` step shows URL + key with copy buttons. Strings only in `messages/en/integrations.json` (`wizard.meta.*`, `wizard.google.*`, `reasons.*`) |
| Adapter shape (CONTRACTS §4) | `{ platform, connectDescriptor, handleWebhook?, health, refresh? }` per platform; `handleWebhook` is the dispatcher entry from §3.2 |

## 7 · Health (feeds F14a)

`health(integrationId) → { status, note? }`, called by the 5-minute `integration.health` job (F14a fills the job; F5/F6 only provide the function):

| State | Meta | Google |
|---|---|---|
| `not_connected` | no token row | no refresh token |
| `connected` | token valid, Page subscribed, expiry >7 days | refresh works, key valid |
| `needs_attention` | token expires in ≤7 days; or a webhook error since the last lead | no lead for 14 days ⚑; or a recent webhook error |
| `broken` | Page access revoked (190) or `subscribed_apps` lost | `invalid_grant` |

Transitions are bell + alert-email events by F14a (no PII: platform, client name, state only).

## 8 · Open decisions (need an answer before the day shown)

| # | Question | Default if nobody answers | Needed by |
|---|---|---|---|
| D-M1 | Facebook Login (classic scopes) or **Facebook Login for Business** (configuration id)? Meta pushes the latter for business integrations ⚑ | Classic scopes in Phase 1 (works in dev mode); switch if App Review asks | D15 |
| D-G1 | Will SHARKX supply a **Google Ads developer token** so the wizard can list accounts and lead forms? | **No.** Type the customer ID, forms appear with the first lead (this plan) | D13 |
| D-G2 | Does the webhook payload tell Search from YouTube forms? If not, is `source = 'google'` for both acceptable? | `google` for all; `youtube` stays unused | D13 |
| D-G3 | "No leads for N days" threshold for Google health (14 proposed) | 14 days | D19 |
| D-A1 | Google key is per connection (this plan) or per form (F6 spec)? | Per connection | D13 |

## 9 · Tests

**Phase 1 (all run in CI, no network):**
- Meta: webhook → `processLeadgen` with the Graph client replaced by `fixtures/meta/*`: single, batch (two leads), duplicate delivery (one lead), unrouted form, deleted lead, revoked token, testing-tool lead (`isTest`), `ad_id` in attribution; ≤30 s budget asserted on the fake clock.
- Meta connect: `startConnect` returns a signed `state`; callback rejects a bad or expired `state`; Page token stored sealed (never plain, never in logs); reconnect keeps `lead_forms`.
- Google: key check (valid, wrong, missing → 401 and **no `webhook_events` row**), throttle on rejects, duplicate, test payload, no-gclid, first-lead form creation + default mapping, `invalid_grant` → broken.
- Both: `can()` + audit row per mutation; a client user can connect its own client and gets 404 for another's; `ingestLead` is the only writer of `leads`.
- Structure tests (house rules): no token, key or lead answer in any log line (reuse the log-scan helper from F3a), no new dependency.
- One e2e (stubbed api): Meta wizard through `oauth → select → mapping`, Google wizard showing URL + key, hub card with the **Test mode** ribbon.

**Phase 2 (manual, evidence kept in the PR):**
- Meta: one real ad lead, ≤30 s; token-expiry drill on staging.
- Google: one real lead per form type; revoke the grant in the Google account and watch health flip to Broken, then Reconnect.

## 10 · Order of work

| Step | What | Owner | Phase |
|---|---|---|---|
| 1 | `contracts:` commit (§2) | Alex | 1 |
| 2 | Webhook dispatcher + OAuth callback + `state` (§3.2–§3.4) | Alex | 1 |
| 3 | Google S1–S3 on fixtures (D13) | John | 1 |
| 4 | Meta S1–S4 on fixtures and the testing tool (D15–16) | Alex | 1 |
| 5 | Registry flip to `fixture`, wizard strings | John / Alex | 1 |
| 6 | Meta App Review approval → registry `live` | Alex | 2 |
| 7 | First real Google lead per form type → registry `live` | John | 2 |

## 11 · Out of scope

Ad spend and campaign management; Click-to-WhatsApp tags; Google Ads offline conversion import and spend data; sending conversions back (that is F11a/F11b); delete a client's data (disconnect for Meta is L6); TikTok, LinkedIn, Snapchat (F9); anything not in PRD F5/F6.

## 12 · Things I could not confirm from the repo (⚑ summary)

Exact Graph error codes for a deleted lead and a revoked token; the exact scope list Meta requires today; whether Page tokens from a long-lived user token still never expire; the testing-tool dummy-value marker; where Google puts `google_key` and the exact payload field names. Each is flagged inline and must be checked against the platform's current docs on the day the step is built, as F3a did, and the fixture recorded from the real response.

## 13 · As built (2026-11-28, phase 1)

What shipped, and where it differs from the plan above.

| Plan | As built |
|---|---|
| Index migration on `integration_tokens(account_ref)` | **Dropped.** The Google key hash lives in a `lead_forms` row (`gk:<sha256>`), which the public lookup policy already allows (§3.1). No migration |
| Route a Meta lead by form, fall back to Page | Form only: `integration_tokens` cannot be read before the project is known |
| Page token sealed alone | Sealed together with the Page name (`{t, n}`), so the hub can show the name; only the token is secret |
| `LeadSource` `ads_role_missing` reason | Not produced: without the Ads API there is no call that can tell. Google admin rights show up when the person adds the webhook in Google Ads |
| Mapping defaults from the form's questions | Meta: questions are fetched when a form is saved. Google: the form and its columns appear with the first lead, and new columns are added as custom answers |
| Webhook dispatcher | `worker/jobs/webhook-process.ts`. A WhatsApp delivery (`object: whatsapp_business_account`) is **left unprocessed** for F3b to claim; nothing else about WhatsApp changed |
| Health | `metaHealth` and `googleHealth` exist and are tested; the `integration.health` job (F14a) does not call them yet |
| Meta `created_time` | Found while testing: Meta writes `+0000`, which Zod's datetime refuses. Normalised in `receivedAtOf` |

Phase 2 is unchanged: App Review and a real ad for Meta, a real lead form per type for Google, then `release: 'live'` in `hub/registry.ts`.

**Review fixes (same day).** The OAuth return now goes to the **web** app (`<APP_URL>/api/oauth/<platform>/callback`), which checks an httpOnly cookie set when the person pressed Connect, then calls `POST /oauth/:platform/complete` on the api with the person's session; the api accepts only a signed state that names that same user and a project they may manage. A bad item in a Meta delivery is skipped and counted (`item_error`) without losing the rest; Graph throttling retries; Google form ids are stored as `google:<id>`. The deploy steps are in `docs/ENVIRONMENTS.md` ("Release checklist: F5 and F6").
