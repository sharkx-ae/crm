# F9b · Technical plan: LinkedIn and Snapchat lead connectors (John, Release 4)

Owner: B (John) · Spec: [F9b](F9b-linkedin-snapchat.md) · Follows: [F9a-technical-plan.md](F9a-technical-plan.md) (the adapter shape, `lead.poll`, `_shared/`) · Tracker: F9.3, F9.4
Written 2026-12-03 against `master` at `db56a90` (F9a committed). ORDER slot D21. Two sub-features: **S1 = F9.3 LinkedIn**, **S2 = F9.4 Snapchat**, built on one shared kit (§2).

**Goal:** LinkedIn Lead Gen Forms and Snapchat lead ads connect (sign in → ad account → forms → fields) and are fixture-verified. LinkedIn delivers leads by a **polling job** through `ingestLead` (source `linkedin`) and survives downtime by backfill from a stored cursor. Snapchat does not follow that poll: its delivery is the form webhook in §14. D1 below was poll-only for both platforms. That decision still stands for LinkedIn. It does not stand for Snapchat, and it was not always a webhook. While a platform has no credentials its card says "Awaiting platform access" with Connect off.

**The key finding: after F9a the two connectors are two small drivers on one flow.** TikTok's connect (callback, one account, then forms, reconnect, `form_taken`), poll and health are not TikTok-specific. F9b writes that flow **once** for the two new platforms (`_shared/account-forms.ts`, driven by a small per-platform driver) and adds only what differs: the HTTP client, the field names and the token rules. TikTok is not touched (see D8).

| Phase | What | Est. |
|---|---|---|
| S0 | Shared kit: poll cursor + window + per-form isolation (`_shared/poll.ts`), generic API error (`_shared/api-error.ts`), account-and-forms flow (`_shared/account-forms.ts`), health, name collapse; env, config and unions widened; contract test learns "deliver by poll" | 0.4 day |
| S1 | LinkedIn: client, driver, fixtures, tests | 0.3 day |
| S2 | Snapchat: client (with token refresh), driver, fixtures, tests | 0.3 day |
| S3 | Web: both cards un-masked, wizard stages, strings, tests; docs, tracker | 0.2 day |

---

## 0 · Starting point (checked on `db56a90`)

| Piece | State | F9b does |
|---|---|---|
| `LeadAdapter` (`_shared/adapter.ts`), registry, `lead.poll` + `lead.poll.sweep` (generic: every adapter with a `poll` slot), `hub/poll.ts` | F9a, done | reuse unchanged. **No new job, no contract change, no migration** |
| `hub/registry.ts`: `awaiting('linkedin')`, `awaiting('snapchat')` | placeholders | real adapters, `awaitingUntilConfigured: true` (card says Awaiting until the env is set, then Test mode) |
| `OauthPlatform = 'meta' \| 'google' \| 'tiktok'`; `Configured`; `ConnectConfig`; `ConnectReason` | F9a | add `linkedin`, `snapchat` |
| `lib/env.ts`: `LINKEDIN_CLIENT_ID/SECRET`, `SNAPCHAT_CLIENT_ID/SECRET` are `.env.example` placeholders only | not validated | two all-or-none optional groups (api and worker), like TikTok |
| web: `MASK.linkedin = MASK.snapchat = 'soon'`; `OAUTH_PLATFORMS`, `leadSource` action enum, `LeadSource`, wizard, hub resume list name the platforms by hand | F9a | one list (`OAUTH_PLATFORMS`) drives them all |
| Seed: `integrations` rows `linkedin` / `snapchat` with `mode: 'awaiting'` for demo and staging projects | seed | **`awaiting` → `fixture` on connect** (F9a review finding 3: `ensureIntegration` keeps an existing row's mode, so a seeded row would never be polled) |
| `integration_tokens (integration_id, account_ref)` sealed with AAD | F5 | one more row per integration: `poll_cursor` (D2) |

---

## 1 · Decisions (recommended answers; approve in one pass)

| # | Decision | Recommended | Why |
|---|---|---|---|
| D1 | Webhook or poll | **Poll only, both platforms.** No `POST /webhooks/linkedin` or `/snapchat`. Snapchat: this cell is the decision as made on 2026-12-03; §14 replaces the Snapchat half. This is not a claim that Snapchat was always a webhook. | The spec says "webhook or polling". LinkedIn pushes only to approved partners (Lead Sync notifications need a separate grant). Snapchat's lead webhook, as understood here, was set up by hand in Ads Manager and had no subscribe call we could rely on. A poll every 15 min has no public endpoint to verify, store or rate-limit, so it was the smaller surface. A webhook can be added later without touching the adapters (the dispatcher is generic). Latency for the client: up to 15 minutes, said honestly on the card and in the go-live notes. Snapchat's half of this decision was wrong. §14 is the correction. LinkedIn stays on the poll. |
| D2 | Poll cursor (spec: "backfill from last cursor") | **A stored cursor, no migration:** a sealed `integration_tokens` row `account_ref = 'poll_cursor'` holding the end time of the last *complete* run. Window = `[max(cursor − 1 h, createdAt, now − 14 d), now]`. The cursor moves **only when every form was polled without an error** (a platform refusal such as a role taken away counts too; only a lead the ingest itself refuses is let go). | Downtime or a failed run leaves the cursor behind, so the next run covers the gap (14-day cap, the leads still carry their own `receivedAt`). The 1 h overlap covers clock skew and leads a platform indexes late; ingest is idempotent on `(project, source, externalId)`. A column on `integrations` would be cleaner but is a migration in Alex's lane; the sealed row can move to a column later with no behaviour change. |
| D3 | What the F9a review found, applied here | (1) `last_data_at` moves only when a lead is **new**; (2) one form that times out or is throttled never stops the others: its error is remembered, the rest are polled, then the run throws so the job retries and the cursor stays; (3) a seeded `awaiting` row becomes `fixture` on connect. (4) Nothing retries a subscription: there is none. | Same bugs would otherwise be copied into two more platforms. TikTok keeps its F9a code until you decide (D8). |
| D4 | Ad account = the one connection | One ad account per client per platform (like Meta's Page, TikTok's advertiser). First save = exactly one account id from those the platform shared; later saves = forms of that account. | Mirrors F5 and F9a, so the web select component is reused as is. |
| D5 | Form ids | `linkedin:<leadGenForm id>`, `snapchat:<form id>` in `lead_forms.external_form_id` (globally unique). | Same reason as `tiktok:` and `google:` (numeric ids can collide across platforms). |
| D6 | Tokens | One sealed JSON per integration (`account_ref = 'oauth'`): `{ t access, r refresh \| null, x access-expiry ms \| null, a account \| null, n name \| null, ids }`. **LinkedIn:** `expires_at` = the access token's end (60 days); health warns 7 days ahead and the person signs in again (a refresh token is stored if sent, but programmatic refresh is a partner feature, ⚑1). **Snapchat:** the access token lives 30 minutes, so it is refreshed with the refresh token before a call, the new value is re-sealed, and `expires_at` stays null (a short access expiry is not a health problem; a refused refresh token is `broken`). | The platforms differ here; the flow does not. |
| D7 | Awaiting | Env unset → card "Awaiting platform access", Connect off, `startConnect` writes nothing (as TikTok). Env set → Test mode ribbon until `release` flips to `live` after the first real lead. LinkedIn's access has no SLA (spec edge case): it stays Awaiting, and the go-live notes (§8) and `docs/ENVIRONMENTS.md` carry it for the dependency log (F15d). | |
| D8 | TikTok and the shared kit | F9b does **not** move TikTok onto `_shared/poll.ts` (its 48-hour rolling window stays). Two defects the F9b code review found in F9a's TikTok **are** fixed in place (§13): the "last lead" time moving on a replayed lead, and TikTok being called inside a transaction. | Moving TikTok onto the kit is a separate follow-up (it would also give TikTok the stored cursor and the slices); the two fixes are small and needed now. |

---

## 2 · Shared kit (S0)

| File | Contents |
|---|---|
| `_shared/api-error.ts` | `LeadApiError(kind, status)`; kinds `unavailable` (timeout, network, 5xx, unreadable body) · `rate_limit` (429) · `auth` (401) · `permission` (403) · `rejected` (other 4xx); `fromHttp(failure)`; `isTransient` (unavailable, rate_limit). Carries no URL, header or body. |
| `_shared/poll.ts` | `pollWindow({ cursor, createdAt, now })`; `readCursor` / `writeCursor` (the sealed row); `pollForms(...)` the isolated loop (per unit: fetch → each lead ingest; transient remembered and the loop continues; `stop` on a refused token; integer counts and reasons only); `noteOf`. |
| `_shared/names.ts` | `collapseName(fields)`: `FIRST_NAME` + `LAST_NAME` → one `FULL_NAME` answer (LinkedIn and Snapchat forms split the name; the CRM keeps one); `defaultTarget(type)`: name / email / phone / custom. |
| `_shared/account-forms.ts` | `AccountFormsDriver` and `makeAccountFormsAdapter(driver)`: `oauth.start`, `oauth.callback`, `choices`, `saveChoices`, `poll`, `health`, `refresh`. The flow is TikTok's, with the network calls outside the database transaction. |
| `_shared/connect-row.ts` (in `account-forms.ts`) | `ensureConnectRow`: `ensureIntegration`, then `awaiting` → `fixture`. |

```ts
type AccountFormsDriver = {
  platform: 'linkedin' | 'snapchat';
  formPrefix: string;                 // 'linkedin:' | 'snapchat:'
  noteAccess: string;                 // integrations.note when the token is refused: 'linkedin_access' | 'snapchat_access'
  leadsBy: 'account' | 'form';        // LinkedIn lists an account's leads, Snapchat a form's
  reasons: { noAccount; permission; unavailable; };   // ConnectReason words per platform
  enabled(cfg): { app } | null;
  authUrl(app, redirectUri, state): string;
  exchange(app, redirectUri, code, now): Promise<{ secret: Secret; expiresAt: Date | null }>;
  fresh?(app, secret, now): Promise<Secret | null>;   // Snapchat: a new access token, or null when still valid
  accounts(app, secret): Promise<{ id; name }[]>;
  forms(secret, accountId): Promise<{ id; name }[]>;
  fields(secret, accountId, formId): Promise<{ key; type }[]>;
  leads(secret, { accountId, formId, window }): Promise<PlatformLead[]>;
};
```

`PlatformLead = { id, formId, createTime, campaign, adId, isTest, fields: { name, type, value }[] }`. Each driver normalises its own response to it; the shared code never sees a platform shape.

---

## 3 · LinkedIn (S1) · folder `linkedin/` → `api.ts`, `index.ts` (driver + adapter)

⚑ = not confirmed against a real app (no credentials). Each is a named constant or one small schema in `api.ts`.

| Step | Call | Notes |
|---|---|---|
| sign in | browser → `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id&redirect_uri&state&scope=r_marketing_leadgen_automation r_ads` | ⚑2 scopes. Redirect URI `<APP_URL>/api/oauth/linkedin/callback` |
| callback | `POST https://www.linkedin.com/oauth/v2/accessToken` (form-encoded: `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `client_secret`) → `access_token`, `expires_in`, `refresh_token?` | web forwards `code` as is |
| accounts | `GET /rest/adAccountUsers?q=authenticatedUser` (ids and roles), then `GET /rest/adAccounts/{id}` for the name | ⚑3 paths. Header `Linkedin-Version: 202410`, `X-Restli-Protocol-Version: 2.0.0` (⚑4) |
| forms | `GET /rest/leadForms?q=owner&owner=(sponsoredAccount:urn:li:sponsoredAccount:{id})` | field list comes from the form's `content.questions` (`predefinedField`, `questionId`) |
| leads | `GET /rest/leadFormResponses?q=owner&owner=(sponsoredAccount:…)&leadType=(leadType:SPONSORED)&submittedAfterTimestamp=<ms>&submittedBeforeTimestamp=<ms>&start&count=100` | one call per account (`leadsBy: 'account'`); each response carries `versionedLeadGenFormUrn`, so only leads of **connected** forms are ingested. Paged; capped at 50 pages (noted when hit). Answers are matched to question names through the form definitions |
| errors | 401 → `auth`; 403 → `permission` (account role too low for lead forms: "ask the account's admin to grant lead-gen access", ⚑5); 429 → `rate_limit` | |

Test leads: the response's `testLeadIndicator` (⚑6) → `isTest`. No webhook (D1).

## 4 · Snapchat (S2) · folder `snapchat/` → `api.ts`, `index.ts`

| Step | Call | Notes |
|---|---|---|
| sign in | browser → `https://accounts.snapchat.com/login/oauth2/authorize?client_id&redirect_uri&response_type=code&scope=snapchat-marketing-api&state` | redirect `<APP_URL>/api/oauth/snapchat/callback` |
| callback | `POST https://accounts.snapchat.com/login/oauth2/access_token` (form: `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri`) → `access_token`, `refresh_token`, `expires_in` (1800) | the access expiry goes in the sealed JSON (`x`), not `expires_at` (D6) |
| refresh | same URL, `grant_type=refresh_token` → new access token | before any call when `x` is within 60 s; the new secret is re-sealed. A refused refresh token = `auth` → `broken`, note `snapchat_access` (⚑7: whether Snapchat rotates the refresh token) |
| accounts | `GET https://adsapi.snapchat.com/v1/me/organizations?with_ad_accounts=true` | ⚑8. **No ad account (or a 403) = the person is not an Organization Admin** → reason `snapchat_org_admin_missing`, a clear message at connect (spec edge case) |
| forms | `GET /v1/adaccounts/{id}/lead_generation_forms` | ⚑3 path; Snapchat wraps rows as `{ sub_request_status, <singular>: {…} }` |
| leads | `GET /v1/lead_generation_forms/{formId}/leads?start_time&end_time&limit=100` + `paging.next_link` | ⚑3 path; one call per form (`leadsBy: 'form'`) |

---

## 5 · Data (no migration)

| Need | Where |
|---|---|
| Connection | `integrations` row `platform = 'linkedin' \| 'snapchat'`, `mode = 'fixture'` on connect, `account_label` = ad account name |
| Token | `integration_tokens` `account_ref = 'oauth'` (D6) and `account_ref = 'poll_cursor'` (D2: the sealed value is an ISO time, never a secret) |
| Forms | `lead_forms` `external_form_id = '<platform>:<id>'`, default mapping from field types, edited later with the existing `saveFormMapping` |
| Leads | `ingestLead({ source, externalId: lead.id, formId, campaign, answers, attribution: { adId }, receivedAt: createTime, isTest })`; `touchLastData` only for a new lead |

## 6 · Env and config

`LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `SNAPCHAT_CLIENT_ID`, `SNAPCHAT_CLIENT_SECRET`: two all-or-none optional groups on api, worker and the integration schema; `requireKeyring` names them. `linkedinEnvOf` / `snapchatEnvOf`, `ConnectConfig.linkedin?` / `.snapchat?`, `Configured` gains both (the hub route builds them from env + keyring, the worker config gains them). `ConnectReason` adds `linkedin_account_missing`, `linkedin_permission_missing`, `linkedin_unavailable`, `snapchat_org_admin_missing`, `snapchat_unavailable`.

## 7 · Web

| File | Change |
|---|---|
| `lib/oauth-cookie.ts` | `OAUTH_PLATFORMS` adds `linkedin`, `snapchat`; one `isLeadSource` guard |
| `lib/actions/hub.ts`, `integrations/page.tsx`, `wizard.tsx`, `hub-grid.tsx` | use that list instead of naming platforms (Change/Reconnect, resume, pending marker, stage keys all follow it) |
| `hub-grid.tsx` | `MASK` keeps only WhatsApp |
| `lead-source-steps.tsx` | `WORDS` for TikTok, LinkedIn, Snapchat built by one function (`source.<platform>.*`; TikTok's keys are unchanged); the two-part select is already generic |
| `messages/en/integrations.json` | LinkedIn and Snapchat words (sign-in, choose account, forms, empty states, errors), the five reasons, notes `linkedin_access`, `snapchat_access`. EN only (AR/FR at D18/F2c) |

Brand: no new components, colours or icons. RTL: logical classes only (the select is existing code).

## 8 · Tests

| # | Test | Where |
|---|---|---|
| T1 | Adapter contract suite for meta, google, tiktok **and linkedin, snapchat**; a pack now says how a lead is delivered (`deliver`: webhook `processEvent` or `poll`) | `_shared/adapter-contract.test.ts`, `tests/fixtures/{linkedin,snapchat}/contract.ts` |
| T2 | Existing Meta/Google/TikTok tests unchanged and green (edits to existing tests, if any, listed in "As built") | as is |
| T3 | Client per platform: sign-in URL, token exchange (form-encoded; secret only in the body), accounts, forms, fields, leads normalised (paging, test flag, name collapse), error mapping (401, 403, 429, 5xx, timeout, bad body), Snapchat refresh, no token/secret/URL in any error | `linkedin/api.test.ts`, `snapchat/api.test.ts` |
| T4 | Connect, for each platform: callback ok / no account / wrong role / bad state; account then forms; reconnect keeps choice, lost account refused; `form_taken` across clients, nothing revealed; audits written; **seeded `awaiting` row becomes `fixture`**; no token, code, state in logs, audit or database in clear | `_shared/account-forms.test.ts` |
| T5 | Poll, for each platform: ingests, replay idempotent, only connected forms; **gap backfill from the cursor** (cursor 3 days old → window starts there; cursor never older than 14 d or `createdAt`); cursor moves only after a clean run; **one form failing transiently does not stop the others** and the run throws with the cursor unmoved; refused token → `broken`, stop; `last_data_at` unchanged for a replayed lead; not connected / awaiting / other platform = no-op; `lead.poll.sweep` queues them | `_shared/account-poll.test.ts` |
| T6 | Pure: `pollWindow`, `collapseName`, `defaultTarget`, `pollForms` isolation | `_shared/poll.test.ts` |
| T7 | Health, each platform: no token, expiry 3 days (LinkedIn) / none (Snapchat), refused token, quiet 15 days, refresh skips outside `live`, refresh probe marks a refused token broken | `_shared/account-health.test.ts` |
| T8 | Hub: env unset → both cards awaiting with Connect off and nothing written; env set → `fixture`; env tests for the two groups | `hub/service.test.ts`, `lib/env.test.ts` |
| T9 | Web: cards un-masked (Awaiting chip + disabled Connect; Test mode when configured), wizard stages, choose step, callback route forwards `code` | `hub-grid.test.tsx`, `account-wizard.test.tsx`, `callback/route.test.ts` |

## 9 · Order of work (commits on `master`; you commit)

1. Tell Alex: `lib/env.ts`, `hub/{registry,routes,service}.ts`, `connect/*`, `routes/oauth.ts` (unions), `worker/jobs/webhook-process.ts` (config only), contract test helper. No job, contract or schema change.
2. `F9b: shared poll kit, account-and-forms flow, health, env and unions` (S0)
3. `F9b: LinkedIn adapter` (S1) and `F9b: Snapchat adapter` (S2), each with its fixtures and tests
4. `F9b: LinkedIn and Snapchat cards and wizard stages` (web)
5. Docs: ARCHITECTURE §7 rows, ENVIRONMENTS (vars, go-live), spec boxes, "As built" here. Tracker via `track.js` only.

## 10 · Go-live checklist (no code, when access arrives)

1. **LinkedIn:** developer app with the Lead Sync product approved (no response time promised: stays Awaiting until then, noted in the dependency log, F15d); redirect URI `<APP_URL>/api/oauth/linkedin/callback`; set `LINKEDIN_CLIENT_ID/SECRET` on api and worker.
2. **Snapchat:** Marketing API app (OAuth client) approved; redirect URI `<APP_URL>/api/oauth/snapchat/callback`; the signing-in user is an Organization Admin of the client's ad account; set `SNAPCHAT_CLIENT_ID/SECRET` on api and worker.
3. Connect the pilot client, submit a test lead per platform, check it arrives within one poll (≤ 15 min) and once, capture the real payloads and replace the `docs`-shape fixtures.
4. Confirm ⚑1 to ⚑8, fix what differs (constants in `api.ts`), flip `release` to `live` in each adapter's `index.ts`.

## 11 · Things I could not confirm (⚑)

| ⚑ | Question | Impact if different |
|---|---|---|
| 1 | LinkedIn: is a refresh token issued to us, and is programmatic refresh allowed? | If yes: add a `fresh` to the LinkedIn driver (the hook exists for Snapchat); until then health says "sign in again" 7 days before the 60-day end |
| 2 | LinkedIn scopes for Lead Sync (`r_marketing_leadgen_automation`, `r_ads`) | one constant |
| 3 | Exact paths and response field names of both platforms' account, form, field and lead calls (`PATHS`, one Zod schema each) | constants and schemas in `api.ts` only |
| 4 | LinkedIn `Linkedin-Version` header value | one constant |
| 5 | LinkedIn: which account role can read lead forms and responses | message wording only |
| 6 | How a test lead is marked on each platform | `isTest` detection only |
| 7 | Snapchat: does a refresh rotate the refresh token? If it does, two runs must not refresh at once (the poll is already one job per integration) | re-seal handling already covers a changed refresh token |
| 8 | Snapchat: how "not an Organization Admin" shows (empty organizations list assumed, or a 403) | the reason mapping in `snapchat/api.ts` |

## 12 · Out of scope

LinkedIn and Snapchat conversion feedback and spend (spec). Webhooks and LinkedIn lead notifications (D1). Moving TikTok onto the shared kit (D8). Arabic and French strings (D18/F2c).

---

## 13 · As built (2026-12-03)

What shipped, and where it differs from the plan above. Everything is fixture-verified; nothing has run against a real LinkedIn or Snapchat app.

| Plan | As built |
|---|---|
| D2: the cursor moves only after a run that read every form without a transient error | **Stricter:** it also stays put when a form was refused (a missing role), so a role taken away for a day does not lose that day's leads once it is allowed again. Only a lead the ingest itself refuses is let go. The cost is a longer window (up to 14 days, idempotent) on every run while a platform keeps refusing. |
| §2 `_shared/connect-row.ts` | No such file: `ensureConnectRow` lives in `_shared/account-forms.ts` next to its only callers. |
| §2 flow "as TikTok's, with the network calls outside the transaction" | Done for choices and saves (read, ask the platform, then write). Token renewal (Snapchat) is also outside any transaction. TikTok still holds its transaction open during the calls (not touched, D8). |
| §8 T1 "a pack says how a lead is delivered" | `ContractPack.deliver` added; `sample` became optional (webhook adapters only). The Meta, Google and TikTok packs gained a one-line `deliver` that calls `processEvent`. |
| §7 web: "one list drives the platforms" | `OAUTH_PLATFORMS` is that list: the Server Action enum, the hub's Change/Reconnect label and unfinished-connect marker, the resume parameter and the wizard stages all read it. `LeadSource` is `OauthPlatform`. `MASK` keeps only WhatsApp. |
| Strings | The sign-in text of both platforms says "new leads arrive about every 15 minutes" (D1 said to be honest about latency). |
| §8 T2 "existing tests unchanged" | Four needed a deliberate edit: `adapter-contract.test.ts` (five packs, delivery through `pack.deliver`), `hub/service.test.ts` (the two cases that used LinkedIn as "a platform with no sign-in" now use WhatsApp, and "stay awaiting" is retitled), `hub-grid.test.tsx` (the F9a assertion that LinkedIn is "still behind its label until F9b" is replaced by the F9b card cases), the callback `route.test.ts` ("an unknown platform" is now `youtube`; Snapchat is a real platform). No assertion was weakened. `lib/env.test.ts` only gained cases. |

**After the code review (2026-12-03), all eight findings corrected:**

| Finding | What changed |
|---|---|
| A window with more leads than one run reads moved the cursor past the rest | Each client call says `truncated`. A run now reads its window **one day at a time** (`sliceWindow`: slices of at most a day, each later one starting a minute early). The cursor moves to the end of the last slice read in full; a slice that was truncated, refused or failed stops the run there (note `truncated:N`) and the next run starts from it. A normal run is one slice, so nothing changes for it. |
| Two runs renewing Snapchat's token at once could mark a healthy connection broken | A renewal the platform refuses is not believed at once: the stored secret is read again, and if another run has stored a new one (rotated refresh token) that one is used (renewing once more only if even it is over). Only then is a refusal final. |
| A failed Snapchat renewal other than "auth" threw on every sweep with nothing on the card | Any renewal the platform refuses for good (auth, permission, a plain refusal) marks the connection broken (Reconnect) with note `snapchat_access`. Downtime and throttling still retry. |
| `FIRST_NAME` / `LAST_NAME` disagreed between a lead and the form's mapping | One rule for both: whichever of the two is there (answered, or asked by the form) becomes `FULL_NAME`. |
| `backfill` threshold and its comment disagreed | Named `SWEEP_PERIOD_MS`; the flag means "more than two sweep periods behind" and the comment says so. |
| The webhook sweep's stuck-row alert was labelled Meta | Fingerprint `webhook.sweep:stuck`, with the count per provider (`byProvider`). The job is still called `meta.sweep`. |
| TikTok: "last lead" time moved on every replayed lead | `touchLastData` only for a new lead (the F9b kit already did this). |
| TikTok: `tiktokSaveChoices` called TikTok inside a transaction | It asks TikTok first and writes afterwards in one short transaction, like the F9b flow. Test: no TikTok call is ever made while a backend is "idle in transaction". |

Both TikTok tests were proved to fail on the old code and pass on the new.

**Seed row:** a seeded `awaiting` row becomes `fixture` on connect (test T4). F9a's TikTok still has that gap (review finding 3).

**Known gaps, none blocking:**
- LinkedIn has no webhook and no lead notifications (D1): the latency is up to 15 minutes plus the platform's own delay. Snapchat's poll-only gap was closed on 2026-12-09 (§14).
- LinkedIn has no token renewal (⚑1): health asks for a new sign-in 7 days before the 60-day end.
- All paths, field names and error shapes are ⚑ constants (§11), unconfirmed.
- A single day with more than 50 pages (5 000) of leads for one client stops the backfill at that day with the note `truncated:N` (and the same on every later run until the platform stops answering more than a run reads); far above what one client produces in a day. The note reaches the worker log only, not the hub card.
- Arabic and French strings wait for the D18/F2c batch.
- F9a's TikTok has not moved onto the shared kit (D8).

**Alex needs to be told about** (not yet done: this plan cannot message anyone): `lib/env.ts` and `lib/env.test.ts` (two new optional groups), `hub/{registry,routes}.ts` (two adapters, two `Configured` fields), `connect/config.ts` (config fields and five reasons), `connect/state.ts`/`store.ts` through the `OauthPlatform` union (widened in F9a, now five values), `worker/jobs/webhook-process.ts` (config only), and the contract-test helper (`tests/helpers/adapter-contract.ts`, `ContractPack.deliver`). No job, contract or schema change.

## 14 · Snapchat lead delivery, as built (2026-12-09)

D1 (poll only) is wrong for Snapchat. Snap's Lead Generation guide has no list-leads call. The path the first build polled is not in that guide, so a successful empty poll was a false success. It is no longer called. LinkedIn stays on the poll.

What shipped, fixture-verified, card still `release: 'fixture'`:

- Saving a chosen form calls `POST /v1/lead_gen/integrations/public_webhook` and seals the returned `hmacSecret` on `account_ref = snap_wh:<form id>`, in the same transaction as the form and the `integration.choices_saved` audit. A form that already points at another address is not deleted (`snapchat_webhook_taken`).
- `POST /webhooks/snapchat` verifies HMAC-SHA256 of `t + "." + raw body` with that form's secret, stores the raw event, queues `webhook.process`, answers 200. A bad signature is 401 and stores nothing. Unset credentials answer 404. `meta.sweep` re-queues an unprocessed Snapchat row.
- The processor routes by `form_id`, maps with the form's default mapping, and ingests (source `snapchat`, deduped on the lead id). A disconnected form is `unrouted` and is not replayed. A chosen form with no sealed secret shows `snapchat_webhook_missing`. An unknown form id is one `lead_forms` read and a refusal: projects are not scanned. A `t` header that is missing or not all digits is refused. There is no short freshness window (⚑11). Only boolean `is_test: true` is a test lead.
- Disconnect deletes the webhook at Snap only when its URL is ours, then deletes the `snap_wh:<form id>` secret and the form rows and sets the connection not connected. A foreign URL is not deleted. Status `broken` still ingests: a Snap outage must not drop the lead.
- The Measurement guide's Lead Gen report confirms a 30-day retention window. It has no lead id, so it is not a catch-up poll.

Still ⚑, because no real delivery has been recorded: the create response is camelCase while other Marketing API responses are snake_case; `is_test` is not in Snap's example; retry timing is not documented; the printed Go sample hash does not match the body as printed. Fixtures carry `"_shape": "docs, not recorded"`.
