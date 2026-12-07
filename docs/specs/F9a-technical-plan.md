# F9a · Technical plan: adapter interface and TikTok (John, Release 4)

Owner: B (John) · Spec: [F9a](F9a-adapters-tiktok.md) · Follows: [F5-F6-technical-plan.md](F5-F6-technical-plan.md) (Meta/Google, the code this extracts from) · Next: [F9b](F9b-linkedin-snapchat.md) (LinkedIn, Snapchat reuse the base) · Tracker: F9.1, F9.2
Written 2026-12-02 against `master` at `fd31b68`. ORDER slot D20–D21. Two sub-features: **S1 = F9.1 shared adapter base**, **S2 = F9.2 TikTok adapter**.

**Goal:** one adapter shape that Meta, Google and TikTok all implement, so the hub, the OAuth callback, the webhook dispatcher and the health job call `adapter.x()` instead of `if (platform === 'meta') … else if ('google')`. TikTok lead forms then connect (sign in → advertiser → forms → fields), deliver leads by webhook **and** by a polling job, both through `ingestLead` (source `tiktok`), and are fixture-verified. While the TikTok app has no credentials the card says "Awaiting platform access" with Connect off.

**The key finding: most of the "shared base" already exists, just not as one interface.** `connect/` (signed state, sealed token store, config, reasons) is shared by Meta and Google today. What is missing is the *dispatch*: four places branch on the platform name (§0). F9a turns those branches into a registry of adapters. That is a refactor of working code, so S1 changes **no behaviour** and is proven by the existing Meta/Google tests staying green plus one new contract test.

| Phase | What | Gives the next phase | Est. |
|---|---|---|---|
| S1 | `_shared/adapter.ts` interface + helpers; Meta and Google wrapped; hub, oauth route, dispatcher go through the registry; adapter contract test | a slot TikTok (and F9b) only has to fill | 0.5 day |
| S2a | TikTok api: env, client (`fetch`), connect, choices, webhook route, processor, poll job, health, fixtures | leads land from fixtures, idempotent | 0.75 day |
| S2b | TikTok web: hub card un-masked, wizard stages, catalog strings; tests | the screens | 0.25 day |

---

## 0 · Starting point (checked on `fd31b68`)

| Piece | State | F9a does |
|---|---|---|
| `integrations/hub/registry.ts` `Adapter = { platform, release, steps, connectEnabled(Configured), reasonKey, health?, refresh? }`; `tiktok` = `awaiting(...)` (Connect always off) | done | **moves** the type to `_shared/adapter.ts` and widens it (§2); TikTok becomes a real entry |
| `Configured = { meta, google }` built in `hub/routes.ts` from `connectConfigOf(env)` | done | adds `tiktok` |
| `hub/service.ts` `startConnect`, `listChoices`, `saveChoices`: `if (platform === 'meta' \| 'google' \| 'website' \| 'csv')` chains | done | **replaces** the meta/google branches with `adapter.start / choices / saveChoices` |
| `routes/oauth.ts` `POST /oauth/:platform/complete`, `params = z.enum(['meta','google'])`, ternary to `metaCallback` / `googleCallback` | done | enum from the registry's OAuth adapters; calls `adapter.callback` |
| `connect/state.ts` `StateClaim.platform: 'meta' \| 'google'`; `connect/config.ts` `redirectUriOf(cfg, 'meta' \| 'google')`; `connect/store.ts` `findIntegration(..., 'meta' \| 'google' \| 'meta_capi')` | done | widen to an `OauthPlatform` union (adds `tiktok`; F9b adds `linkedin`, `snapchat`) |
| `connect/config.ts` `ConnectReason` (10 values) | done | adds `advertiser_missing`, `tiktok_unavailable` (§4.1) |
| `worker/jobs/webhook-process.ts`: `provider === 'google'` → `processGoogleLead`; `provider === 'meta'` + `object: 'page'` → `processLeadgen`; WhatsApp separate | done | adds a `provider → adapter.processEvent` lookup; Meta/WhatsApp object split stays inside Meta |
| `webhooks/sweep.ts`: re-queues unprocessed rows **`WHERE provider = 'meta'` only** (Google rows are not swept either) | Alex's module | `provider IN (meta, google, tiktok)` (tell Alex; own commit). Fixes a latent Google gap too |
| `isUniqueViolation`, `markBroken`, "touch `last_data_at`", "insert lead_form with `form_taken`" are copy-pasted in `meta/service.ts` and `google/service.ts` | duplicated | moved to `_shared/` and imported by all three |
| `integration.health` queue: in `jobs.ts` + policy (cron `*/5`), **no handler** (F14a, Alex) | not built | F9a only supplies `tiktok.health` / `refresh` in the registry; F14a calls them |
| Enums: `source` and `hubPlatform` already contain `tiktok`; `integrations.platform` is text; `integration_tokens` keyed `(integration_id, account_ref)`; `lead_forms.external_form_id` globally unique | done | **no migration** (§3) |
| Seed: `integrations` row `{ platform: 'tiktok', status: 'not_connected', mode: 'awaiting' }` | done | unchanged |
| web `hub-grid.tsx`: `MASK.tiktok = 'soon'` (greyed "Coming soon", no button) | done | remove TikTok from `MASK` (D3) |
| web `lib/oauth-cookie.ts` `OAUTH_PLATFORMS = ['meta','google']`; `lib/actions/hub.ts` `leadSource = z.enum(['meta','google'])`; `wizard.tsx` / `lead-source-steps.tsx` `LeadSource = 'meta' \| 'google'`, Meta has a two-part select (Page → forms) | done | add `tiktok`; TikTok reuses the two-part select (advertiser → forms) |
| `tests/fixtures/{meta,google}/*.json`, `setGoogleFetch` / Meta graph stub pattern | done | `tests/fixtures/tiktok/*` + `setTiktokFetch` |

**Result:** no contract shape change in `hub.ts`, no migration, one new job name (D2), one new env group, one new public route. Alex's modules touched: `webhooks/sweep.ts` (one `WHERE`), `worker/registry.ts` + `jobs/webhook-process.ts` (dispatch), `meta/service.ts` (imports the moved helpers, no logic change). All need a heads-up first (CLAUDE.md "one owner per module").

---

## 1 · Decisions (recommended answers; approve in one pass)

| # | Decision | Recommended | Why |
|---|---|---|---|
| D1 | Where the interface lives | `api/src/modules/integrations/_shared/adapter.ts` (spec path) exporting `LeadAdapter`; `hub/registry.ts` keeps the **list** (order, release flags) and imports the type. Website and CSV stay "simple" entries (no OAuth, no processor). | The registry already is the single place the hub reads; the type moves, the list stays. |
| D2 | How polling runs | New queue **`lead.poll`** `{ integrationId: uuid, projectId: uuid }` (one job per connected polling integration) plus cron **`lead.poll.sweep`** `{}` every 15 min that enqueues one `lead.poll` per connected integration whose adapter has `poll` (singletonKey = integrationId, so runs never overlap). Generic, so F9b LinkedIn (poll-only) adds nothing. **Contract change** in `contracts/jobs.ts` + `lib/queue/policy.ts` → own `contracts:` commit, tell Alex. | Spec edge case "polling overlaps previous run" is solved by singletonKey + `externalId` idempotency. |
| D3 | Hub card while no TikTok credentials | Drop `tiktok` from web `MASK`. Registry entry `release: 'fixture'`, `connectEnabled: on => on.tiktok`, `reasonKey: 'awaiting'`. Env unset → card shows the **Awaiting access** chip and a disabled Connect with "Awaiting access. Connect stays off until the platform approves SharkX." (existing string). Env set → **Test mode** ribbon (existing F14b behaviour) until we flip `release` to `live` after the first real lead. | Matches the spec wording and needs zero new hub UI. LinkedIn/Snapchat stay masked until F9b. |
| D4 | Poll cursor (no migration) | **Rolling window**: each poll asks TikTok for leads created in `[max(now − 48 h, integration.createdAt), now]`. Duplicates are dropped by `ingestLead`'s unique `(project_id, source, external_id)`. Keep `last_data_at` as today. A persisted cursor (needed for F9b's "backfill after downtime") is decided in F9b. | No migration in Release 4 week; correct by construction because ingest is idempotent. 48 h covers a full-day worker outage. |
| D5 | Webhook vs poll as primary | **Both on, webhook primary.** The webhook path gives real-time; the poll path is the safety net (TikTok says webhook leads collected before subscription are **not** backfilled, and delivery is not guaranteed). The same `processTiktokLead(projectId, integrationId, lead)` is called by both. | Spec: "webhook or polling job"; the overlap costs nothing thanks to D4. |
| D6 | `lead_forms.external_form_id` for TikTok | Prefix `tiktok:<form_id>` (Google already uses `google:<id>`). | The column is globally unique; Meta and TikTok ids are both numeric strings and could collide. |
| D7 | Which account is "the" connection | One advertiser per client (like one Meta Page). First save = exactly one `advertiser_id`; later saves = form ids of that advertiser. Tokens: one sealed row `account_ref = 'oauth'` (the access token) + the chosen advertiser id stored as `integrations.account_label` source data in the sealed JSON (like Meta's `sealPage`). | Mirrors F5 so the web select component is reused as-is. |
| D8 | Token expiry | Store `expiresAt` when TikTok returns one, else `null`. Health uses the existing `healthOfExpiry` (moved to `_shared/health.ts`): ≤ 7 days → `needs_attention`, expired → `broken`. An auth error from any TikTok call → `broken`, note `tiktok_access` (Reconnect button). | Spec edge case "token expiry → needs_attention". Sources disagree on whether Marketing API tokens expire (⚑1), so the code handles both. |
| D9 | Webhook authenticity | Route answers **404 while `TIKTOK_*` is unset** (same as Meta). With credentials: verify the signature header as documented (⚑2) with `safeEqual` before storing; bad → 401, nothing stored, rejected-request rate limit (copy of Google's 20 / 10 min). Until the header format is confirmed against a real delivery, the processor **never trusts lead content from the body**: it uses the body only for `lead_id` / `form_id` / `advertiser_id` and re-reads the lead from the API with the client's token. | House rule "verify → store → 200 → queue" holds; an unconfirmed signature cannot inject a lead. |

---

## 2 · S1 · Shared adapter base (F9.1)

### 2.1 The interface (`_shared/adapter.ts`)

```ts
export type LeadAdapter = {
  platform: HubPlatform;
  release: 'live' | 'fixture' | 'awaiting';
  steps: ConnectStep[];                               // connectDescriptor.steps (CONTRACTS §4)
  connectEnabled(on: Configured): boolean;
  reasonKey: string | null;
  // connect (OAuth adapters only)
  oauth?: {
    start(session, projectId, cfg): Promise<{ integrationId: string; oauthUrl: string }>;
    callback(cfg, session, q: { code?, state?, error? }, log): Promise<CallbackResult>;
  };
  choices?(projectId, cfg): Promise<{ choices: Choice[] }>;
  saveChoices?(session, projectId, ids: string[], cfg): Promise<void>;
  // lead retrieval
  webhookProvider?: string;                            // webhook_events.provider this adapter consumes
  processEvent?(event: { id; payload; projectId: string | null }, cfg, log): Promise<{ note: string | null }>;
  poll?(projectId, integrationId, cfg, log, now?): Promise<{ ingested: number; note: string | null }>;
  // health
  health?(args: { projectId; integrationId }, cfg, now?): Promise<{ status: HealthState; note: string | null }>;
  refresh?(args: { projectId; integrationId }, cfg): Promise<{ status: HealthState; note: string | null }>;
};
```

Meta's `health` (`metaHealth(projectId, integrationId)`) and Google's (`googleHealth(..., cfg)`) get thin wrappers to the one signature; WhatsApp keeps its existing pair. CONTRACTS §4 "Adapter" line is updated to this shape (doc, in the `contracts:` commit).

### 2.2 Shared helpers (moved, not rewritten)

| File | Contents | From |
|---|---|---|
| `_shared/adapter.ts` | `LeadAdapter`, `Configured = Record<'meta'\|'google'\|'tiktok', boolean>`, `OauthPlatform` | `hub/registry.ts` |
| `_shared/leads.ts` | `isUniqueViolation`, `touchLastData(projectId, integrationId)`, `markBroken(projectId, integrationId, note)` (+ `emitChange('health')`), `addLeadForms(tx, { projectId, integrationId, forms: [{ externalFormId, name, mapping }] })` → `'ok' \| 'form_taken'` (savepoint per insert, as Meta does) | `meta/service.ts`, `google/service.ts` |
| `_shared/health.ts` | `healthOfExpiry`, `EXPIRY_WARN_DAYS`, `quietHealth(lastDataAt, createdAt, now, days = 14)` | `meta/service.ts`, `google/service.ts` (`QUIET_DAYS`) |
| `_shared/http.ts` | `jsonFetch(schema, url, init, toError)`: timeout 10 s, Zod-parsed body, maps network/5xx → `unavailable`, else `rejected`; a settable fetch for tests | pattern of `google/oauth.ts` `post()` (Google keeps its own file; TikTok and F9b use this) |

`connect/` stays where it is (it already is the shared OAuth part); only its platform unions widen.

### 2.3 Call sites that switch to the registry

1. `hub/service.ts` — `startConnect`: `if (adapter.oauth) { started = await adapter.oauth.start(...); audit connect_started; return {..., oauthUrl} }`. `listChoices` / `saveChoices`: `adapter.choices?.(...) ?? { choices: [] }` / `adapter.saveChoices ?? throw VALIDATION no_select_step`. Website / CSV / WhatsApp branches stay as they are.
2. `routes/oauth.ts` — `params = z.object({ platform: z.enum(OAUTH_PLATFORMS) })`; `adapterByPlatform.get(p).oauth.callback(...)`.
3. `worker/jobs/webhook-process.ts` — after the WhatsApp check: `const a = adapterByProvider.get(event.provider)`; Meta's `processEvent` keeps the `isLeadgenPayload` check internally (returns `null` note + leaves row unprocessed for unknown objects, as today). Tests keep injecting handlers (the `Handlers` param becomes `Map<provider, processEvent>`).
4. `hub/routes.ts` — `Configured` adds `tiktok: !!cfg.tiktok && !!cfg.ring`; the `/forms` route accepts any adapter that has forms (`meta`, `google`, `tiktok`).

### 2.4 Adapter contract test (`_shared/adapter-contract.test.ts`)

One `describe.each([meta, google, tiktok])` with a per-adapter fixture pack (`tests/fixtures/<platform>/contract.ts` exporting `{ stubNetwork(), connect(), sampleEvent | samplePoll, expectedLead }`). Every adapter must:

- declare `steps` that start with `oauth` and end with `mapping`; `connectEnabled({all false}) === false` with a non-null `reasonKey`;
- `oauth.start` → URL carries a state that `verifyState` accepts for that platform;
- `oauth.callback` with a bad state → `{ connected: false, reason: 'denied' }`, nothing written;
- process its sample delivery (webhook and/or poll) → exactly one lead with `source = platform`, the mapped name/phone/email, `formId`;
- process it **again** → still one lead, `last_data_at` set;
- `health` with no token → `not_connected`; after a revoked-token fixture → `broken`.

Existing Meta/Google unit and route tests must pass unchanged (that is S1's proof of "no behaviour change").

---

## 3 · Data (no migration)

| Need | Where |
|---|---|
| Connection | `integrations` row `platform = 'tiktok'`, `mode` `fixture` on connect (as Meta), `account_label` = advertiser name |
| Token | `integration_tokens` `account_ref = 'oauth'`, sealed JSON `{ t: access_token, a: advertiser_id \| null, n: advertiser_name \| null, ids: authorized advertiser ids }`, `expires_at` per D8. AAD binds it to the row (existing `aadOf`) |
| Forms + mapping | `lead_forms` `external_form_id = 'tiktok:<form_id>'`, default mapping from TikTok's field types (`name`/`email`/`phone_number` → name/email/phone, rest `custom`); edited later with the existing `saveFormMapping` |
| Raw deliveries | `webhook_events` `provider = 'tiktok'`, `external_id = 'lead:<lead_id>'` when the body has one, else `sha256:<body>` |
| Leads | `ingestLead({ source: 'tiktok', externalId: lead_id, formId: 'tiktok:<form_id>', campaign: campaign_name ?? campaign_id, answers, attribution: { adId, utm_* if present }, receivedAt: create_time, isTest })` |

---

## 4 · S2 · TikTok adapter (F9.2)

Folder: `api/src/modules/integrations/tiktok/` → `api.ts` (HTTP client), `service.ts` (connect, choices, process, poll, health), `index.ts` (the `LeadAdapter`), tests beside them.

### 4.1 Env (`lib/env.ts`, `.env.example`, docs/ENVIRONMENTS.md, Railway)

`TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`: all-or-none, optional everywhere, api **and** worker (worker needs them for poll/retrieve). `requireKeyring` adds "`TIKTOK_APP_SECRET` is set". `tiktokEnvOf` / `getTiktokEnv` like Google. `ConnectConfig.tiktok: TiktokEnv | null`. Redirect URI = `<APP_URL>/api/oauth/tiktok/callback` (the web route, like Meta/Google). New `ConnectReason`s: `advertiser_missing` (signed in but no advertiser authorised: "Your TikTok account did not share any ad account. Sign in with a user who has access to the client's TikTok ad account."), `tiktok_unavailable`.

### 4.2 Connect (oauth → select advertiser → select forms → mapping)

| Step | Call (TikTok Business API v1.3, ⚑3 confirm paths on access) | Our side |
|---|---|---|
| start | browser → `https://business-api.tiktok.com/portal/auth?app_id=…&state=…&redirect_uri=…` | `ensureIntegration(tiktok, 'fixture')`, signed state, `connect_started` audit (hub) |
| callback | `POST /open_api/v1.3/oauth2/access_token/` `{ app_id, secret, auth_code }` → `access_token`, `advertiser_ids`, `scope` | web route forwards `auth_code` as `code` (TikTok's param name differs: web callback reads `auth_code` when platform is tiktok). Empty `advertiser_ids` → `advertiser_missing`. Seal token; reconnect keeps the chosen advertiser if still in `advertiser_ids`, else `advertiser_missing` (like Meta's `page_role_missing`). Audit `integration.connected` / `reconnected`, `emitChange('health')` |
| choices (1) | `GET /oauth2/advertiser/get/` (names for the ids) | `kind: 'account'` choices |
| save (1) | — | exactly one advertiser id ∈ token's ids → status `connected`, `account_label`, audit `choices_saved`, subscribe webhook (below) |
| choices (2) | `GET /page/get/` (instant forms of the advertiser, `business_type: LEAD_GEN`) | `kind: 'form'` choices |
| save (2) | `GET /page/field/get/` per form (best effort, like Meta's questions) | `addLeadForms` with default mapping; `form_taken` on conflict; audit |
| subscribe | `POST /subscription/subscribe/` `{ subscribe_entity: 'LEAD', callback_url: <API_PUBLIC_URL>/webhooks/tiktok, … }` | failure does **not** fail the connect (poll still works); note `webhook_off` on the row → health `needs_attention` with a plain note |

"Lead Management > Leads Retrieval" permission missing (TikTok error on page/lead calls) → `reason: 'page_role_missing'`-style message: new key `leads_permission_missing`, explained in plain words (ARCHITECTURE §7 "the adapter explains a missing role").

### 4.3 Webhook `POST /webhooks/tiktok` (`api/src/routes/webhooks/tiktok.ts`)

Copy of `routes/webhooks/google.ts`: own encapsulated plugin with a raw-buffer JSON parser (1 MB), 404 while unset, rejected-request limiter, **verify signature (D9) → `storeWebhook(provider 'tiktok')` → enqueue `webhook.process` (singletonKey = row id) → 200**. Queue failure → 500 so TikTok retries. Registered in `app.ts`. The row's `project_id` stays null; the processor routes by `form_id` (as Meta does).

### 4.4 Processor (`processEvent`, worker)

`payload` → Zod envelope (`lead_id`, `form_id`/`page_id`, `advertiser_id`, `create_time`) → find `lead_forms` by `tiktok:<form_id>` (system lookup) → confirm the owning integration is `tiktok` (inside its project) → open token → **re-read the lead** from the API (D9) → `processTiktokLead`. Error handling copies Meta's: network/5xx/rate-limit → throw (queue retries); auth error → `markBroken('tiktok_access')`, skip; lead gone / form not connected → counted skip, row marked processed with a note; one bad item never blocks the rest. Test leads (TikTok "Create test lead" / mock flag ⚑4) → `isTest: true`.

### 4.5 Poll (`poll`, job `lead.poll`)

For a connected integration with an advertiser: list leads created in the D4 window for each connected form (⚑5: TikTok's lead API is an async *download task*: create task → check status until `SUCCEED` → download; the client wraps that in one function with a bounded wait of ~60 s, else throws `unavailable` and the next run retries). Each lead → `processTiktokLead` (idempotent). Outcome logged as integer counts only. `lead.poll.sweep` cron enqueues only for `status IN (connected, needs_attention)` and `mode != 'awaiting'`.

### 4.6 Health

`health` (cheap DB read): `not_connected` without token/advertiser; `broken` if note `tiktok_access`; else worst of `healthOfExpiry(expiresAt)`, `webhook_off` → `needs_attention`, `quietHealth(14 days)`. `refresh` (API probe, hourly by F14a): `advertiser/get` with the token; auth error → `broken`. Skips when `mode` is not `live` or there is no token (CONTRACTS §4).

### 4.7 Fixtures (`api/tests/fixtures/tiktok/`)

Built from the shapes in TikTok's v1.3 docs and marked `"_shape": "docs, not recorded"` until a real payload replaces them: `oauth-token.json`, `oauth-token-no-advertiser.json`, `advertisers.json`, `pages.json`, `page-fields.json`, `subscribe.json`, `webhook-lead.json`, `webhook-lead-batch.json`, `lead-task-create.json`, `lead-task-status.json`, `lead-download.json`, `error-token.json` (auth), `error-permission.json`, `error-rate-limit.json`, plus `contract.ts` for §2.4.

---

## 5 · Web (John)

| File | Change |
|---|---|
| `lib/oauth-cookie.ts` | `OAUTH_PLATFORMS` adds `'tiktok'` |
| `app/api/oauth/[platform]/callback/route.ts` | reads `code ?? auth_code` (TikTok's name) before forwarding |
| `lib/actions/hub.ts` | `leadSource` enum adds `'tiktok'` |
| `components/integrations/lead-source-steps.tsx` | `LeadSource` adds `tiktok`; `MetaSelect` generalised to `AccountThenForms` with per-platform words (`source.pages` → `source.accounts.tiktok` etc.); Meta behaviour unchanged |
| `components/integrations/wizard.tsx` | `leadSource` includes tiktok; `stageKeys` tiktok = `['oauth','account','forms','fields']` |
| `components/integrations/hub-grid.tsx` | remove `tiktok` from `MASK` (D3) |
| `messages/en/integrations.json` | TikTok stage labels, account/forms headings, empty states, reasons `advertiser_missing`, `leads_permission_missing`, `tiktok_unavailable`, note `webhook_off`, `tiktok_access`. EN only (AR/FR at D18/F2c) |

Brand rules: no new components or colours; the TikTok mark already exists in `source-marks.ts`. RTL: no new physical classes. Mapping step is the existing `MappingStep` + `saveFormMapping`.

---

## 6 · Tests

| # | Test | Where |
|---|---|---|
| T1 | Adapter contract suite (§2.4) for meta, google, tiktok | `_shared/adapter-contract.test.ts` |
| T2 | Existing Meta/Google service, route, dispatcher tests unchanged and green | as is |
| T3 | TikTok client: success, timeout → `unavailable`, 5xx, auth error, rate limit, bad body | `tiktok/api.test.ts` |
| T4 | Connect: callback ok / no advertiser / reconnect keeps choice / reconnect lost advertiser; save advertiser then forms; `form_taken` across clients; audits written; no token in logs | `tiktok/service.test.ts` (DB) |
| T5 | Webhook route: 404 unset, 401 bad signature + nothing stored, 200 + one row + one job, duplicate delivery not re-queued, rate limit after 20 bad | `routes/webhooks/tiktok.test.ts` |
| T6 | Replay idempotency: webhook fixture twice → 1 lead; poll fixture twice → 1 lead; webhook then poll of the same lead → 1 lead; overlapping `lead.poll` jobs share singletonKey | `tiktok/process.test.ts` |
| T7 | Health: no token, expiring in 3 days → needs_attention, expired → broken, `tiktok_access` → broken, quiet 15 days → needs_attention | `tiktok/health.test.ts` |
| T8 | Hub: env unset → card `connectEnabled:false`, `reasonKey:'awaiting'`, `startConnect` refused with nothing written; env set → `release:'fixture'` | `hub/service.test.ts` |
| T9 | Sweep re-queues an unprocessed `tiktok` (and `google`) row | `webhooks/sweep.test.ts` |
| T10 | Web: hub card TikTok shows Awaiting chip + disabled button with reason (unmasked); wizard TikTok stages; callback route maps `auth_code` | `hub-grid.test.tsx`, `wizard.test.tsx`, `callback/route.test.ts` |

`node scripts/verify.mjs --all` before each push (both apps change).

---

## 7 · Order of work (commits on `master`)

1. **Tell Alex** (one message): the adapter refactor touches `webhook-process.ts`, `worker/registry.ts`, `webhooks/sweep.ts`, `meta/service.ts` imports; new job `lead.poll` + `lead.poll.sweep`; CONTRACTS §4 adapter line.
2. `contracts: F9a lead.poll jobs and adapter shape` — `contracts/jobs.ts`, `lib/queue/policy.ts`, CONTRACTS.md §4/§5; `node scripts/sync-contracts.mjs`.
3. `F9a: shared adapter interface and helpers; Meta and Google behind it` — S1, T1 (meta+google only), T2. `track.js F9.1 --status now`.
4. `F9a: webhook sweep covers google and tiktok` — Alex's module, own commit, T9.
5. `F9a: TikTok env, client and fixtures` — T3.
6. `F9a: TikTok connect, advertiser and forms` — T4, T8. Hub registry entry.
7. `F9a: TikTok webhook, processor and poll job` — T5, T6, T7; contract test gains tiktok. `track.js F9.1 --status done --pct 100`.
8. `F9a: TikTok card and wizard stages` (web) — T10. `track.js F9.2 --status done --pct 100` (fixture-verified; live verification stays on the go-live list).
9. Docs: ARCHITECTURE §7 TikTok row (webhook + poll, env names), ENVIRONMENTS (vars), F9a spec acceptance boxes, "As built" note here.

---

## 8 · Go-live checklist (no code, when TikTok access arrives)

1. TikTok for Business developer app approved; scopes include **Lead Management → Leads Retrieval** and advertiser read.
2. Set `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET` on api + worker (production), redirect URI `<APP_URL>/api/oauth/tiktok/callback` in the app settings.
3. Connect the pilot client, create a test lead with TikTok's test-lead tool, check it arrives by webhook and by poll (one lead), capture the real payloads and replace the `docs`-shape fixtures.
4. Confirm ⚑1–⚑6 below, fix anything that differs, flip `release` to `live` in the registry (removes the Test mode ribbon).

---

## 9 · Things I could not confirm (⚑) — check in the TikTok developer portal on day 1 of access

| ⚑ | Question | Impact if different |
|---|---|---|
| 1 | Do Marketing API access tokens expire? (sources disagree: "no expiry until revoked" vs "short-lived + refresh token") | If they expire: add a refresh-token exchange in `api.ts` (~1 h); health already handles `expiresAt` |
| 2 | Lead webhook signature: header name and algorithm (HMAC-SHA256 with the app secret over timestamp + body is assumed) | Only `verifyTiktokSignature` changes; until confirmed the processor re-reads every lead (D9), so no forged lead can land |
| 3 | Exact v1.3 paths: `page/get`, `page/field/get`, `subscription/subscribe`, lead task paths (docs show both `page/lead/...` and `pages/leads/...`) | Constants in `api.ts` only |
| 4 | How a test lead is marked in the payload | `isTest` detection only |
| 5 | Is there a synchronous "get lead by id" call, or only the download task? | If only the task: the webhook path uses the body's lead content after signature check (D9 relaxes once ⚑2 is confirmed) |
| 6 | The numeric `code` TikTok puts in a non-200 body for a refused token, a missing permission and throttling (`AUTH_CODES`, `PERMISSION_CODES`, `RATE_LIMIT_CODES` in `tiktok/api.ts` are from memory), and the response field names the client reads (`page_id`, `page_name`, `field_name`, `field_type`, `fields`) | A wrong code makes a refused token look like a plain refusal (no `broken` mark) or the reverse; constants and one schema each |

## 10 · Out of scope

TikTok conversion feedback and spend (spec). LinkedIn and Snapchat (F9b, which reuses S1, `lead.poll`, `_shared/http.ts`). The `integration.health` job itself (F14a, Alex).

Sources for the TikTok API facts above: [TikTok API for Business: retrieve leads](https://business-api.tiktok.com/gateway/docs/index?identify_key=2b9b4278e47b275f36e7c39a4af4ba067d088e031d5f5fe45d381559ac89ba48&language=ENGLISH&doc_id=1701890905779201), [TikTok lead retrieval permissions](https://ads.tiktok.com/gateway/docs/index?identify_key=2b9b4278e47b275f36e7c39a4af4ba067d088e031d5f5fe45d381559ac89ba48&language=ENGLISH&doc_id=1701890921224193), [TikTok: troubleshoot webhooks](https://ads.tiktok.com/help/article/troubleshoot-webhooks?lang=en), [Redpoint: TikTok API token notes](https://docs.redpointglobal.com/bpd/tiktok-api), [Unified.to: TikTok Ads API key](https://unified.to/blog/how_to_get_your_tiktok_ads_api_key).

---

## 11 · As built (2026-12-03)

What shipped, and where it differs from the plan above. Everything is fixture-verified; nothing has run against a real TikTok app.

| Plan | As built |
|---|---|
| S1 `Configured` and `OauthPlatform` carry `tiktok` | `OauthPlatform` does; `Configured` gained `tiktok` with the TikTok connect step (S1 had no TikTok to configure). `ConnectConfig.tiktok` is optional so configs built before F9a still type-check |
| Webhook dispatcher: `Handlers` becomes a `Map` | It does, and the old `{ leadgen, google }` object is still accepted (the existing tests inject it unchanged). `processEvent` may return `null`: "not my delivery, leave the row unprocessed" (Meta needs it for WhatsApp) |
| `release: 'fixture'`, card says Awaiting while the env is unset | New optional adapter flag `awaitingUntilConfigured`: the card reads `awaiting` while `connectEnabled` is false and `fixture` once it is on. Only TikTok sets it; Meta and Google show `fixture` as before |
| `webhook_events.external_id = lead:<lead_id>` | Not done: the shared `storeWebhook` always keys on the sha256 of the bytes and has no override, and it is Alex's module. Identical retries still collapse to one row; any other duplicate is caught by `ingestLead`'s own idempotency |
| Wizard stage keys `oauth, account, forms, fields` | `oauth, advertiser, forms, fields`: `wizard.stage.account` already means Google's "Add customer ID" |
| Strings: reasons and notes | Added the three reasons, the two notes and the TikTok words. The hub card now shows a plain-words line for a note that has words in the catalog (it never showed any before); a note with no words stays hidden, so no raw codes reach the screen |
| `tests/fixtures/tiktok/` list | Plus `lead.json` (the by-id read). `contract.ts` landed with the adapter, in step 7 |
| T10 web tests in `wizard.test.tsx` | New `tiktok-wizard.test.tsx` (the existing files are untouched); `hub-grid.test.tsx` and the callback `route.test.ts` gained cases |
| Existing tests unchanged | Three needed a deliberate edit: `sweep.test.ts` (its "other provider" is now `linkedin`, since TikTok rows are swept), `queue.test.ts` (the two new queues have handlers and a schedule), `r1-route-isolation.test.ts` (a case for `POST /webhooks/tiktok`, as that test demands for every route) |
| Env, signature, error codes, field names | All named ⚑ constants (§9), plus ⚑6 added during the build: TikTok's non-200 error codes and response field names |

**Known gaps, none blocking:**
- A missing Leads Retrieval permission at run time is counted in the row and poll notes (`leads_permission`) but does not change the hub card. It is explained only at connect time.
- If TikTok has no by-id lead read (⚑5), the webhook path counts every lead as `lead_gone` and closes the row; the 15-minute poll then brings the lead in within its 48-hour window. The by-id fallback to the webhook body is not built.
- Arabic and French strings wait for the D18/F2c batch.

**Alex was told about:** `webhooks/sweep.ts` (providers `meta, google, tiktok`), `worker/registry.ts` and `worker/jobs/webhook-process.ts` (dispatch through the registry; `configOfWorker` is exported), `meta/service.ts` (imports of the moved helpers), the `lead.poll` and `lead.poll.sweep` jobs, and the CONTRACTS §4 adapter line.
