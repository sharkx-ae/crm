# F16f · LinkedIn Lead Gen Forms go-live (app, Lead Sync access, first real lead)
Owner: Alex for the platform steps (SHARKX Company Page super admin needed); the LinkedIn module is John's, so code changes go through him · Days 20–30 · Release none · Status: **code done on fixtures and reviewed (R-L); Lead Sync access granted (seen 2026-12-12); credentials set in Railway 2026-12-12 (deploy and card check pending)** · Tracker: F16.6 · Related: F9b, [platform setup PDF](../go-live/SHARKX-LinkedIn-platform-setup-2026-12-09.pdf)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
LinkedIn grants Lead Sync access, a person who can read a client's Lead Gen Forms connects an ad account, responses arrive every 15 minutes, and the LinkedIn card is Live.

## Done
- Code F9.3: connect (sign in, one ad account, forms stored as `linkedin:<id>`), default mapping, 15-minute polling, health, reconnect, fixtures (docs-shape). Polling only; notifications are not built (see LI3 below: they exist and are not stated to be partner-only).
- LI3 hardening (2026-12-09, code only, `release` stays `fixture`): ad id read from `associatedEntity.associatedCreative`; sign-in refuses a grant without `r_marketing_leadgen_automation` and stores nothing; scope sent as `%20`; a leads page with nothing new (paging ignored) is not called read, so the cursor stays; the hub card says "ends in N days" in the last 7 days and "sign-in has ended" after, both with Reconnect.
- Setup guide written (PDF, 2026-12-09). Redirect `https://tech.sharkx.ae/api/oauth/linkedin/callback`. No webhook exists for this product.
- `LINKEDIN_CLIENT_ID/SECRET` are optional in the env: unset, the card says "Awaiting access".
- **2026-12-10, on LinkedIn:** Company Page checked; app SHARKX CRM created (standalone, tied to the SHARKX Page, privacy URL and logo set); redirect saved exactly once with no other entry; credentials stored in the password manager entry "SHARKX CRM LinkedIn production" (not yet set in Railway). Token life 2 months. No webhook field anywhere.
- **2026-12-10, Page verified (LI1).** The Page super admin is named and approved the Verify link. The app's Page link is confirmed.
- **2026-12-10, Lead Sync form submitted.** LinkedIn accepted the Standard Tier access form and is reviewing it. The next email is from Microsoft Vetting Services to the business address. LinkedIn then checks the business and may ask for more documents. The decision arrives by email. No response time is promised.
- **2026-12-12, Lead Sync access granted (LI2).** On the app's Products tab, Lead Sync API (Standard Tier) is listed under Added products. The Auth tab lists `r_marketing_leadgen_automation`, `r_ads`, `r_ads_leadgen_automation`, `r_organization_admin`, `r_events` and `r_liteprofile`; there is no `rw_ads`. The CRM asks for only `r_marketing_leadgen_automation r_ads` at sign-in (`SCOPES` in `api.ts`). The decision email itself has not been read by development: confirm it and file it with the password manager entry.

## Not done
| Step | What | Depends on |
|---|---|---|
| LI1 | **Done 2026-12-10.** Page super admin named. App's Page link confirmed | SHARKX |
| Verify | **Done 2026-12-10.** The Page super admin approved the Verify link | LI1 |
| Redirect | **Done 2026-12-10** (once, https, no trailing slash, nothing on Railway) | LI1 |
| LI2 | **Granted, seen 2026-12-12** (submitted 2026-12-10). Standard Tier. Scopes confirmed on the Auth tab, no `rw_ads`. Open: confirm the decision email and note its date | LinkedIn |
| LI3 | **Done 2026-12-09** (see the table below). Docs read; polling confirmed as correct; no newer lead API replaces Lead Sync | Alex |
| Secrets | Client ID and secret are already in "SHARKX CRM LinkedIn production" (2026-12-10). **Scopes confirmed 2026-12-12. Set on the production api and worker in Railway 2026-12-12 (reported by Vansh; development has not seen the dashboard).** `origin/main` already holds the LinkedIn code including R-L (d16452c). Still to check: both services redeployed from a commit at or after d16452c, and the hub card no longer says "Awaiting access" | Alex |
| LI4 | Per client: ad account, a person whose role can read responses (Account Manager is safe; the exact narrower role is unconfirmed), live Lead Gen Form ads | Client |
| LI5 | Connect a test ad account, pull a test lead, record sanitised fixtures | Deploy check, then LI4 |
| LI6 | One real lead end to end; set `release: 'live'` for linkedin | LI5 |
| Reminder | Access lasts about 60 days and is not renewed in the background: a reconnect reminder (day 50) per client in the runbook; card prompts about 7 days before expiry | Alex |

## LI3 · what the docs confirm (read 2026-12-09, learn.microsoft.com/en-us/linkedin, view li-lms-2026-11)
Pages: `marketing/lead-sync/leadsync` (L), `marketing/versioning` (V), `marketing/integrations/migrations` (M), `marketing/increasing-access` (A), `marketing/integrations/ads/account-structure/create-and-manage-account-users` (U) and `...-accounts` (AA), `shared/authentication/authorization-code-flow` (C), `shared/authentication/programmatic-refresh-tokens` (R), `shared/api-guide/concepts/error-handling` (E). The separate leadFormResponses and leadgenforms pages returned 404; their content is on L.

| Item in `api.ts` | Result | Page |
|---|---|---|
| `adAccountUsers?q=authenticatedUser`, headers, `elements[].account` URN | Confirmed. Needs `r_ads` (or `rw_ads`) | U |
| `adAccounts/{id}` returns `id` (number) and `name` | Confirmed | AA |
| `leadForms?q=owner&owner=(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A…)&start&count`; `questions[].questionId / name / predefinedField` | Confirmed. Max `count` not stated | L |
| `leadFormResponses?q=owner&owner=…&leadType=(leadType:SPONSORED)` | Confirmed; `leadType` is required. Needs URN-encoded owner and Rest.li 2.0 header | L |
| `submittedAtTimeRange` | **Still assumed (⚑):** docs say "Epoch format only"; the `(start:…,end:…)` syntax is not stated. The request is sent as milliseconds (sample `submittedAt` is 13-digit ms). R-L: a 10-digit value on a lead is read as seconds; a lead outside the asked window means that window is not called read. An empty page still cannot show which unit the server applied | L |
| `start`/`count` paging on `leadFormResponses` | **Still assumed (⚑):** not stated; the response has a `paging` object. R-L: when `paging.total` is larger than the page, the next `start` is the next lead, not the next hundred. With no total, one more page is asked. A repeated page is not called read. Capped at 50 pages | L |
| Response shape: `id` (string), `submittedAt` (ms), `versionedLeadGenFormUrn`, `testLead`, `formResponse.answers[].answerDetails.textQuestionAnswer / multipleChoiceAnswer`, numeric `questionId` | Confirmed from the sample. The schema table omits the `answerDetails` wrapper: **⚑ both shapes are read** (R-L). Multiple-choice answers are option ids, option text is in the form definition (stored as ids today, ⚑) | L |
| Ad id | **Fixed:** docs put it at `associatedEntity.associatedCreative`, not under `leadMetadata` (old place still read) | L |
| Scopes | `r_marketing_leadgen_automation` reads leads; `r_ads` and `rw_ads` "cannot retrieve leads". Never `rw_ads`. Space-delimited, sent as `%20` | L, A, C |
| Token response `scope` | Returned, space-delimited. Connect now refuses a grant without the lead scope (a response with no `scope` cannot be checked and passes) | C |
| Access-token life | Confirmed: 60 days (`expires_in` 5184000) | C |
| Refresh token | Only "approved Marketing Developer Platform partners". We expect none; the field is stored when present and **never used**. Proposal only: if LinkedIn ever enables it for the app, renewing would remove the day-50 reminder (a year-long refresh token, no background renewal built) | C, R |
| Roles | Member needs **both** an ad account role (`ACCOUNT_BILLING_ADMIN`, `ACCOUNT_MANAGER`, `CAMPAIGN_MANAGER`, `CREATIVE_MANAGER`, `VIEWER`) **and** a role on the Company Page linked to the ad account (`ADMINISTRATOR`, `LEAD_GEN_FORMS_MANAGER`, `CURATOR`, `CONTENT_ADMINISTRATOR`, `ANALYST`). The setup PDF's "Account Manager is the safe role" is incomplete: the page role is needed too. The hub message now says so | L |
| Failure status for a missing lead permission | **⚑** docs list both 403 ("roles") and 401 ("member doesn't have lead access permission"). A 401 reads as a refused token and shows Reconnect; if a real wrong-role call returns 401, add a body-based split | L, E |
| Expired or revoked token | 401 (docs) → `auth` → Reconnect. Error code name not stated | E |
| Rate limits for these calls | Not stated (429 is handled as retry) | E |
| Notifications | `leadNotifications` (webhook) exists: HTTPS only, validated by LinkedIn about every 2 hours (HMAC-SHA256 of a challenge with the client secret), up to 1,500 subscriptions per owner and lead type, deliveries can repeat (de-dupe on response URN plus `occurredAt`). Not stated to be partner-only; same Lead Sync approval. The docs give no polling guidance and do not call polling wrong. **Proposal, not built:** add it as a faster path later and keep the poll as reconciliation | L |
| `API_VERSION = '202611'` | Confirmed Active, latest, sunset **2027-11-16** (each version is supported at least a year). A sunset version answers 426 `NONEXISTENT_VERSION`. R-L: that marks the card broken (`linkedin_version`) and the poll stops; the cursor stays. Reminder is in `api.ts` (`API_VERSION_SUNSET`); put 2027-10-01 in the calendar | V, M, E |

## Review R-L (2026-12-11)

Code and fixtures only. `release` stays `fixture`. Nothing was called on LinkedIn. John owns this module and must be told before it is pushed. The shared poll and health flow (`account-forms.ts`) gained an optional stop for HTTP 426; Snapchat does not set it.

| # | Severity | Verdict | Where | What | Fix |
|---|---|---|---|---|---|
| 1 | should-fix | finding, confirmed | `linkedin/api.ts` listLeads | A page shorter than 100 was treated as the end, and the next `start` jumped by 100. Leads after a short page were skipped and the cursor moved. A later page that throws still returns nothing, so a failure halfway does not move the cursor. The same response id is ingested once. | The next `start` is how many leads this page returned. `paging.total`, when present and larger, means there is another page. With no total, one more page is asked. A repeated page, an unreadable element, or the 50-page cap sets `truncated`, so the cursor stays. |
| 2 | should-fix | finding, ⚑ | `linkedin/api.ts` submittedAt | The request is milliseconds. A 10-digit `submittedAt` was stored as 1970, and leads outside the window still counted as a full read. | Both units are read on the lead. A lead outside the window (plus one hour) means the window is not called read; the lead is still returned. An empty page cannot show the unit, so that case is not guessed. |
| 3 | should-fix | finding, ⚑ | `linkedin/api.ts` answers | Only `answerDetails` was read. The schema page omits that wrapper, so those answers would be stored empty and the cursor could move. | Both the wrapped and the unwrapped shape are read. An empty string is kept. Option text is still the ids (⚑). |
| 4 | should-fix | finding, confirmed | `linkedin/api.ts` listLeads | One element that failed the schema failed the whole page, so every lead on that page waited forever and the card stayed connected. | The good leads are returned. The window is not called read. |
| 5 | should-fix | finding, confirmed | `api.ts` + `account-forms.ts` poll | 426 `NONEXISTENT_VERSION` was `rejected`. The cursor stayed and the card stayed connected: a silent stall. | Status 426 (also when only the body code says so). The card is broken, note `linkedin_version`, the poll stops, the 5-minute read keeps the note. The cursor stays. A live probe that then succeeds clears it. |
| 6 | — | ok | connect, `api.ts` authUrl | A grant without `r_marketing_leadgen_automation` stores nothing. `rw_ads` is never requested. Scope is space-delimited as `%20`. State is checked. The redirect is built here, not taken from the query. The refresh token is stored and never used. Tokens are AES-256-GCM. Errors carry no token, secret, URL or body. | — |
| 7 | — | ok, ⚑ | 401 vs 403 | 401 is a refused token and shows Reconnect. 403 at poll time does not move the cursor and does not change the card, so a role given back the next day is still read. Docs list both statuses for a missing lead permission. | No body split. The 401 permission body is not in the fixtures or the notes. Guessing it would mis-label a revoked token. |
| 8 | — | ok | `integrations.json` `linkedin_permission_missing` | The connect failure says the person needs a role on the ad account and on the company page. | — |
| 9 | — | ok | mapping | `testLead`, ad id from `associatedEntity.associatedCreative` (old place still read), form id `linkedin:<id>`, unknown `questionId` kept as `question_<id>`. A lead with no email and no phone is still stored. Blank answers are dropped at ingest. | — |
| 10 | — | ok | tenant | Poll and connect use `withSystem`. The callback checks `can()`. Connect, save and ingest each write an audit row. Zod at the HTTP boundary. The poll log is kind and status only. | — |
| 11 | — | ok | `health.ts` `healthOfExpiry` | Warning at 7.0 days or less, broken at the expiry instant. Compared in UTC milliseconds, not a local calendar day. | — |
| 12 | — | ok | strings | The new card sentence is in `messages/en/integrations.json`. No physical-direction Tailwind was added. | — |

Nits left: `listForms` reads one page (a client has a handful). The day count on the card rounds up, so "7 days" can show when a little more than 6 days remain; the warning still starts at 7.0 days. A missing `scope` on the token response cannot be refused at connect.

Still ⚑, needs a real lead: the `submittedAtTimeRange` syntax when the page is empty, whether `start`/`count` are honoured, multiple-choice option text, a 401 whose body is a missing lead permission rather than a revoked token.

## Acceptance criteria
- [x] Lead Sync approved with the two read scopes (seen 2026-12-12).
- [ ] Credentials stored (done in Railway 2026-12-12); the card leaves "Awaiting access" (not yet checked).
- [ ] A real response arrives within 15 minutes plus LinkedIn's delay and maps correctly.
- [ ] Expiry prompt tested; reconnect works; fixtures re-recorded; release flag flipped.

## Edge cases
- Grant without the lead scope: connect stops with the permission message and stores nothing.
- Paging not honoured by LinkedIn: a page that repeats leads already seen is not marked read, so the cursor stays. A short page with no `paging.total` asks for one more page before it is trusted. A day with more leads than 50 pages stops there (`truncated`) and the next run starts again from the cursor. Whether LinkedIn honours `start`/`count` is still ⚑.
- Rejection: a new app and a new request are required; keep the card on "Awaiting access" and log the dated dependency.
- Wrong product ticked: stop and ask before submitting; it can burn the app.
- Client's contact lacks the role: connect fails with a clear message; use a person with the right role.

## Dependencies
F9b (code, done on fixtures), F16a (domains). Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (for example the day-50 reconnect reminder) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md).

## Out of scope
Campaign management, `rw_ads`, matched audiences, messaging members.
