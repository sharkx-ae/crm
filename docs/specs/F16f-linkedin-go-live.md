# F16f · LinkedIn Lead Gen Forms go-live (app, Lead Sync access, first real lead)
Owner: Alex for the platform steps (SHARKX Company Page super admin needed); the LinkedIn module is John's, so code changes go through him · Days 20–30 · Release none · Status: **code done on fixtures; app created on LinkedIn 2026-12-10, Page verification pending** · Tracker: F16.6 · Related: F9b, [platform setup PDF](../go-live/SHARKX-LinkedIn-platform-setup-2026-12-09.pdf)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
LinkedIn grants Lead Sync access, a person who can read a client's Lead Gen Forms connects an ad account, responses arrive every 15 minutes, and the LinkedIn card is Live.

## Done
- Code F9.3: connect (sign in, one ad account, forms stored as `linkedin:<id>`), default mapping, 15-minute polling, health, reconnect, fixtures (docs-shape). Polling only; notifications are not built (see LI3 below: they exist and are not stated to be partner-only).
- LI3 hardening (2026-12-09, code only, `release` stays `fixture`): ad id read from `associatedEntity.associatedCreative`; sign-in refuses a grant without `r_marketing_leadgen_automation` and stores nothing; scope sent as `%20`; a leads page with nothing new (paging ignored) is not called read, so the cursor stays; the hub card says "ends in N days" in the last 7 days and "sign-in has ended" after, both with Reconnect.
- Setup guide written (PDF, 2026-12-09). Redirect `https://tech.sharkx.ae/api/oauth/linkedin/callback`. No webhook exists for this product.
- `LINKEDIN_CLIENT_ID/SECRET` are optional in the env: unset, the card says "Awaiting access".
- **2026-12-10, on LinkedIn:** Company Page checked; app SHARKX CRM created (standalone, tied to the SHARKX Page, privacy URL and logo set); redirect saved exactly once with no other entry; credentials stored in the password manager entry "SHARKX CRM LinkedIn production" (not yet set in Railway). The Products tab shows one lead product, Lead Sync API (Standard Tier), greyed out until the Page is verified. Scopes empty (expected). Token life 2 months. No webhook field anywhere. The Verify step was not done: the work login is not an admin of the Page.

## Not done
| Step | What | Depends on |
|---|---|---|
| LI1 | **Partly done 2026-12-10:** Page confirmed and app SHARKX CRM created. Still open: name the Page super admin. Also confirm the app's Page link opens linkedin.com/company/sharkxmarketing (the app card says Advertising Services, the public Page says Marketing Services) | SHARKX |
| Verify | The Page super admin approves the Verify link (it expires: generate it only when they are ready). Products stay locked until then | LI1 |
| Redirect | **Done 2026-12-10** (once, https, no trailing slash, nothing on Railway) | LI1 |
| LI2 | Request the **Lead Sync** product (not the Advertising API); scopes `r_marketing_leadgen_automation` and `r_ads` only; never `rw_ads`. **A rejected request cannot be re-sent on the same app**: send a screenshot of the form to development before submitting. Write down the submit date; no response time is promised. A registered legal entity may be asked for | LI1 |
| LI3 | **Done 2026-12-09** (see the table below). Docs read; polling confirmed as correct; no newer lead API replaces Lead Sync | Alex |
| Secrets | Client ID and secret are already in "SHARKX CRM LinkedIn production" (2026-12-10). After approval: confirm both scopes are granted (and no `rw_ads`), then development sets them in Railway | Approval |
| LI4 | Per client: ad account, a person whose role can read responses (Account Manager is safe; the exact narrower role is unconfirmed), live Lead Gen Form ads | Client |
| LI5 | Connect a test ad account, pull a test lead, record sanitised fixtures | LI4 |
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
| `submittedAtTimeRange` | **Still assumed (⚑):** docs say "Epoch format only"; the `(start:…,end:…)` syntax and ms unit are not stated (sample `submittedAt` is 13-digit ms) | L |
| `start`/`count` paging on `leadFormResponses` | **Still assumed (⚑):** not stated; response has a `paging` object. Code now treats a page with nothing new as "not read in full" | L |
| Response shape: `id` (string), `submittedAt` (ms), `versionedLeadGenFormUrn`, `testLead`, `formResponse.answers[].answerDetails.textQuestionAnswer / multipleChoiceAnswer`, numeric `questionId` | Confirmed from the sample. The schema table omits the `answerDetails` wrapper: **⚑ check on a real lead.** Multiple-choice answers are option ids, option text is in the form definition (stored as ids today, ⚑) | L |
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
| `API_VERSION = '202611'` | Confirmed Active, latest, sunset **2027-11-16** (each version is supported at least a year). A sunset version answers 426 `NONEXISTENT_VERSION` (read as `rejected`, so the poll would stall). Reminder is in `api.ts` (`API_VERSION_SUNSET`); put 2027-10-01 in the calendar | V, M, E |

## Acceptance criteria
- [ ] Lead Sync approved with the two read scopes.
- [ ] Credentials stored; the card leaves "Awaiting access".
- [ ] A real response arrives within 15 minutes plus LinkedIn's delay and maps correctly.
- [ ] Expiry prompt tested; reconnect works; fixtures re-recorded; release flag flipped.

## Edge cases
- Grant without the lead scope: connect stops with the permission message and stores nothing.
- Paging not honoured by LinkedIn: the window is not marked read, so the cursor stays and nothing is lost; a day with more leads than one page would then be re-read each run (fix on the first real lead if it happens).
- Rejection: a new app and a new request are required; keep the card on "Awaiting access" and log the dated dependency.
- Wrong product ticked: stop and ask before submitting; it can burn the app.
- Client's contact lacks the role: connect fails with a clear message; use a person with the right role.

## Dependencies
F9b (code, done on fixtures), F16a (domains). Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (for example the day-50 reconnect reminder) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md).

## Out of scope
Campaign management, `rw_ads`, matched audiences, messaging members.
