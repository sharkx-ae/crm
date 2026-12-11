# Connector go-live: prompt run book (Snapchat, LinkedIn, TikTok)

Updated 2026-12-10. This file holds the prompts, in the order to run them, with the gates between them. It holds no secret, token or account id. Platform facts live in the setup PDFs in this folder; day-by-day state lives in `docs/meta-go-live-data.js` and the F16e to F16g specs.

## How to use this run book

1. One prompt per fresh Claude Code session, opened at `e:\SHARKS`. `CLAUDE.md` loads by itself; the prompts add the task rules.
2. Run the prompts of one connector in the order of its row below. Do not start a review before its build is committed.
3. A BUILD or CODE CHECK prompt changes code and commits to `master` (never pushes). A REVIEW prompt changes nothing and reports. A GUIDE prompt is for a normal chat: it talks you through platform screens.
4. Read every review before deploying. A "no" on "safe to deploy" stops everything.
5. Nothing is pushed until you say so, and `node scripts/verify.mjs` has passed.
6. Never paste a secret, token or password into any chat. Client IDs, redirect URLs and permission names are fine.

## Order and state

| # | Connector | Prompt | Kind | State |
|---|---|---|---|---|
| S1 | Snapchat | Lead webhook build | BUILD | **Done.** Commits 4f88962 and 2ecc7b8, on `origin/master` |
| S2 | Snapchat | Review of the webhook build | REVIEW | **Done.** Fixes bbd0819 and a2093e5, on `origin/master`. What is left is in `docs/specs/F16g-2-snapchat-finish.md` |
| S3 | Snapchat | Real account steps (list below) | You | After S2 is clean and the build is deployed |
| L1 | LinkedIn | Check the code against LinkedIn's docs | CODE CHECK | **Done.** Commits af032c1 and 556aa67, on `origin/master` |
| L2 | LinkedIn | Review of that check | REVIEW | **Next** (prompt R-L below) |
| L3 | LinkedIn | Platform setup guide | GUIDE | Start now: approval has no published time (prompt G-L below) |
| L4 | LinkedIn | Real account steps (list below) | You | After approval |
| T1 | TikTok | Check the code against TikTok's docs, fix the signature question | CODE CHECK | **Next** (prompt C-T below) |
| T2 | TikTok | Review of that check | REVIEW | After T1 (prompt R-T below) |
| T3 | TikTok | Platform setup guide | GUIDE | Start now: review has no published time (prompt G-T below) |
| T4 | TikTok | Real account steps (list below) | You | After approval and a clean T2 |

Parallel work that does not depend on code: L3 and T3 (platform approvals are the slow part). Start both as soon as a super admin and a Business Center admin are available.

## Gates (nothing goes live until all are true)

- Review says "safe to deploy" and the blockers it names are fixed.
- `node scripts/verify.mjs` passes; the release is `master` to `main` by pull request (CLAUDE.md), never a direct push to `main`.
- A real lead has arrived once end to end, the fixtures are re-recorded with fake personal data, and only then the card's `release` changes from `fixture` to `live`.
- No client is told that leads are flowing before then.

## Real account steps

**Snapchat (S3).** Deploy the build to the api Snap will call. Then, on the already connected test ad account (you are its Organization Admin): save ONE test form (that creates the webhook and seals its secret). If save says the form already sends leads elsewhere, remove that webhook in Ads Manager and save again. Send one test lead. Re-record the fixtures. Send one real lead. Only then set the card to live. Do not open any client's forms before this works.

**LinkedIn (L4).** Platform guide first. After Lead Sync approval: store the credentials in the password manager entry `SHARKX CRM LinkedIn production`; confirm the granted scopes are `r_marketing_leadgen_automation` and `r_ads` and not `rw_ads`; development sets `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` on the production api and worker (not web) and redeploys; connect a test ad account on a call; submit one test lead; wait up to 15 minutes; re-record fixtures; one real lead; then live. Put a day-50 reconnect reminder on each client (access lasts about 60 days).

**TikTok (T4).** Platform guide first. After approval: store the credentials in `SHARKX CRM TikTok production`; development confirms `APP_URL` and `API_PUBLIC_URL`, sets `TIKTOK_APP_ID` and `TIKTOK_APP_SECRET` on the production api and worker (not web) and redeploys; connect a test advertiser on a call; run TikTok's test lead on the form; on the first delivery confirm the real signature header (capture the header name only, never the body); re-record fixtures; one real lead; then live.

## Common task rules (every BUILD, CODE CHECK and REVIEW prompt below already includes them)

- Do not set `release: 'live'`. Do not touch the real platform apps, Railway, production data or any real client form.
- No push. Commits on `master`, prefix `F9a:` or `F9b:`. Stage by path. Biome only on files you changed. `node scripts/verify.mjs` before reporting done.
- Tracker only through `node scripts/track.js <ID> --status <s> --pct <n> --note "<max 10 words>"`.
- No PII, token, secret or webhook body in logs, alerts or error text.

---

# PROMPT R-S: review the Snapchat webhook build (REVIEW)

````
Review the Snapchat lead webhook build. This is a REVIEW: read, test, and report findings. Do not change code, do not push, and do not touch Railway, the Snapchat app, or any real form. If you find a clear bug, describe it with a failing test idea; wait for my go-ahead before fixing.

## What to review
Two local commits on `master`, not pushed:
- 4f88962 "F9b: deliver Snapchat leads on a per-form webhook"
- 2ecc7b8 "F9b: record the Snapchat lead webhook in the go-live notes"
Use `git show` and `git diff 4f88962^..2ecc7b8`. Also read docs/specs/F16g-snapchat-go-live.md and docs/specs/F9b-technical-plan.md.
Pattern to compare against: api/src/routes/webhooks/tiktok.ts and api/src/modules/integrations/tiktok/{webhook,process,service}.ts.

## What the build claims (verify each against the code, not the commit message)
- POST /webhooks/snapchat: raw body, signature check, raw event stored FIRST, queue `webhook.process`, answer 200. Bad or missing signature = 401 and nothing stored. Unset credentials = 404. Same 20-per-10-minute rejected-request limit as TikTok.
- Signature (from Snap's docs): header `Signature` = hex HMAC-SHA256 of `t + "." + raw UTF-8 body`, with the timestamp in header `t`. Per-form secret.
- The CRM creates the webhook when a form is saved (POST /v1/lead_gen/integrations/public_webhook with form_id, webhook_url), seals the returned `hmacSecret` (AES-256-GCM, account_ref `snap_wh:<form id>`). A form already pointing elsewhere is left alone (`snapchat_webhook_taken`).
- The secret is chosen by reading `form_id` from the body, then checking only that form's secret. A form with no stored secret is refused even if another form on the same ad account has one.
- The old list-leads poll is removed. The processor routes by form id, default mapping, dedupe on the platform lead id, test leads when `is_test` is true, a disconnected form is closed as unrouted and never replayed. `snapchat_webhook_missing` shows on the hub. `snapchat` is in the sweep.

## Review these specifically (highest risk first)
1. SECRET SELECTION BEFORE VERIFICATION. The code reads `form_id` from an UNVERIFIED body to pick the secret. Check: bounded body size and JSON depth, no unbounded work or DB amplification for random form ids, identical response and similar timing for "unknown form", "no secret" and "bad signature" (no form-existence oracle), constant-time compare, malformed or duplicate keys in the JSON, and that `form_id` cannot be smuggled (type confusion, number vs string, unicode) to select another form's secret.
2. REPLAY. Is the `t` timestamp checked against a tolerance window? If not, a captured valid delivery can be replayed forever (the raw-byte hash dedupes only the same bytes). Say whether Snap's docs require or allow a tolerance, and what the code does. Check missing or non-numeric `t`.
3. WRITE ACCESS. Creating a webhook is a WRITE into the client's Snap account. Our guide, privacy page and terms say read-only and "no permission that creates or changes". Find out what Snap permission the call needs and what the CRM actually requests. Check the legal copy (privacy and terms pages in web/) and the setup docs still tell the truth. Report any mismatch; do not edit legal pages.
4. SIDE EFFECTS ON SAVE. The webhook is created automatically when a form is saved. Check: the network call happens outside any open DB transaction (as TikTok does); a partial failure (Snap created it but our save fails, or the reverse) leaves no orphan and gives a clear retry state; saving twice is idempotent; a `can()` check and an audit row exist for the mutation; no secret in audit or logs. Check what Disconnect does: delete the webhook at Snap, delete the sealed secret, or leave a live webhook pointing at us? What happens to deliveries for it afterwards?
5. SEALED SECRET. account_ref `snap_wh:<form id>`: can a form id collide across clients or ad accounts? Is the secret scoped to the connection and project so one client's form cannot be bound to another client's secret? RLS and `client_access` for the new storage. A client-role response must never include the secret or webhook internals.
6. PROCESSOR. Routing by form id to exactly one project; a form id shared by two connections; lead dedupe key; field mapping with missing or extra answers; PII never logged; `is_test` handling (a real lead must not be marked test; a test with no flag is "unrouted" by design: confirm that is safe, not silently dropped).
7. FAILURE PATHS. A queue failure answers 500 so Snap retries: confirm a retry cannot create a second row or a second lead. Sweep: stuck rows re-queued with their own key; the stuck alert includes snapchat.
8. NO FALSE SUCCESS. With the poll removed, a connection with forms but no webhook, or no deliveries yet, must never show healthy or a misleading last lead. Check hub states, health and strings (English catalog; no hard-coded strings; logical CSS if any UI changed).
9. TEST QUALITY. Are the valid-signature fixtures generated by the same code they test (circular)? Is there a test with an independently computed HMAC? The notes say Snap's printed Go sample hash did not match the printed body: check the implemented algorithm still follows the documented one and that this is recorded.
10. HYGIENE. The docs commit also swept in earlier uncommitted notes (Google, the Snapchat sign-in, F15/F16 tracker rows). Check 2ecc7b8 contains nothing that does not belong, no secret, token, account id or personal data, and that tracker-data.js and plan-data.js changed only through the proper script. Do NOT include or revert any other uncommitted file.
11. RULES. Walk CLAUDE.md "Never" and "Conventions": verify signature before processing, raw event first, withTenant/withSystem only, Zod at boundaries, env only via lib/env.ts, relative imports with .ts, no enums, no new dependencies, no caching of tenant data, `release` still 'fixture'.

## How to work
- Run the new tests and `node scripts/verify.mjs --all` once; report the results, do not rerun repeatedly.
- Try to break it with throwaway tests in the scratchpad, NOT in the repo, for items 1, 2 and 5 (random form ids, replayed delivery, cross-form secret).
- Biome only on files you touch (none). Do not stage or commit anything.

## Output
A findings list, most severe first. For each: severity (blocker / should-fix / nit), file:line, what is wrong, a concrete failing scenario, and the smallest fix. Then:
- "Safe to deploy to the api Snap will call?" yes or no, with the blockers that decide it.
- What I must do on the real account only after deploy, and any change to the order of those steps (confirm that saving a form is the moment a webhook is created, so I must save only the test form on the test ad account).
- Anything in docs (F16g, Part J, the setup PDF) that is now wrong or still says "allowlist".
````

---

# PROMPT R-L: review the LinkedIn code check (REVIEW)

````
Review the LinkedIn connector check. This is a REVIEW: read, test, report. Do not change code, do not push, do not touch Railway, the LinkedIn app or production data. If you find a clear bug, describe a failing test; wait for my go-ahead before fixing.

## What to review
Two local commits on `master`, not pushed:
- af032c1 "F9b: check LinkedIn against current docs; require the lead scope at connect, read the ad from associatedEntity, guard ignored paging, word the expiry warning"
- 556aa67 "F9b: F16f spec records the LinkedIn docs check (LI3); tracker note"
Use `git show` for each. Read docs/specs/F16f-linkedin-go-live.md and docs/specs/F9b-technical-plan.md (LinkedIn parts). Code: api/src/modules/integrations/linkedin/ and the shared kit in api/src/modules/integrations/_shared/. Delivery is POLLING every 15 minutes (LinkedIn has no webhook for this product); that is correct, do not suggest a webhook.

## Review these specifically (highest risk first)
1. SCOPE GATE AT CONNECT. A connection without `r_marketing_leadgen_automation` must not be stored. Check the exact comparison (scope string splitting, case, order, extra scopes), what the person sees, that nothing is half-saved, and that a connection with only `r_ads` cannot reach the polling job. Check that `rw_ads` or any write scope being granted is refused or at least flagged.
2. READING THE AD FROM `associatedEntity`. Check the response schema is tolerant of missing and extra fields, that a response with no associated ad does not crash the poll or drop the lead, and that the mapping to the right form and account is by id, never by position.
3. PAGING. "Guard ignored paging": prove that when LinkedIn ignores `start` or `count` the loop terminates (MAX_PAGES), never duplicates leads, and never silently drops the tail. A truncated run must continue on the next run from the stored cursor. Check the 14-day catch-up bound and the day slices.
4. DEDUPE. A LinkedIn response id must map to exactly one lead across overlapping windows, retries and a reconnect. Look for time-boundary bugs (submittedAt vs window edges, time zones, millisecond vs second units).
5. EXPIRY AND RECONNECT. Sign-in lasts about 60 days and is not refreshed. Check: the card warns inside the last 7 days, the wording is accurate (does not promise auto-renewal), an expired token during a poll becomes a clear Reconnect state (kind `auth`) with no retry storm, a refresh token (if issued) is stored sealed but not silently used, and no alert includes the token or response body.
6. ROLE / PERMISSION. A person without an ad-account role, or without Lead Gen read access, gets one clear message from the existing reasons in index.ts. Check there is a test and that no role names are claimed beyond what the docs state.
7. API VERSION. `API_VERSION` and its sunset date (2027-11-16 per the notes): is the sunset recorded in code comments and docs? Is the header sent on every call? Is there a cheap reminder?
8. TENANT SAFETY. All lead writes via withSystem(projectId) or withTenant; a connection can only write to its own project; RLS and `client_access` unchanged for new columns; client-role responses never include tokens or raw LinkedIn payloads.
9. TEST QUALITY. Fixtures are "docs, not recorded". Check the new tests are not circular (fixtures built by the code under test), cover scope missing, ignored paging, missing associatedEntity, expired token, duplicate responses, and wrong role. List what is untested.
10. HYGIENE. Check both commits contain only LinkedIn work and docs for it; no secret, token, account id or personal data; tracker changed only through scripts/track.js; `release` still 'fixture'; no new dependency; Strings only in the catalog; RTL / logical CSS if UI changed.
11. RULES. CLAUDE.md "Never" and "Conventions": Zod at boundaries, env only via lib/env.ts, relative imports with .ts, no enums, no PII in logs.

## How to work
- Run the LinkedIn tests and `node scripts/verify.mjs --all` once; report results.
- Try to break it with throwaway tests in the scratchpad, NOT in the repo: ignored paging, empty scope, overlapping windows, expired token mid-run.
- Do not stage or commit anything. Do not touch any other uncommitted file.

## Output
A findings list, most severe first: severity (blocker / should-fix / nit), file:line, what is wrong, a concrete failing scenario, the smallest fix. Then:
- "Safe to connect a real LinkedIn app and ad account?" yes or no, with the deciding blockers.
- Which ⚑ assumptions are still unconfirmed and can only be settled by a real response.
- Anything in docs (F16f, Part I, the setup PDF) that is now wrong.
````

---

# PROMPT G-L: LinkedIn platform setup guide (GUIDE, normal chat)

````
You are guiding me, step by step, through setting up LinkedIn for SHARKX CRM. I do the clicking on LinkedIn; you tell me exactly what to do, one step at a time, and wait for my reply before the next step. Keep each step short: who, where, what to enter, what I should see, and when to stop and send you a screenshot. If a screenshot I send looks different from what you expected, say so and adjust. Do not skip ahead.

## What we are setting up
SHARKX CRM (SHARKX L.L.C FZ, an advertising agency in Dubai) reads LinkedIn Lead Gen Form responses, read-only, for advertising clients who connect their own ad account. LinkedIn does not push leads: our server asks LinkedIn every 15 minutes. There is NO webhook URL to enter anywhere. If any screen asks for one, stop and tell me.

## Fixed values (type them exactly, never autocomplete)
- App name: SHARKX CRM
- Company: SHARKX L.L.C FZ
- Website / home: https://tech.sharkx.ae/
- Privacy policy: https://tech.sharkx.ae/privacy
- Terms: https://tech.sharkx.ae/terms
- Redirect URL (exactly once, https, no trailing slash, no space): https://tech.sharkx.ae/api/oauth/linkedin/callback
- Create the app at: https://www.linkedin.com/developers/apps
- App logo: a square image of the red SHARKX icon. If the crop cuts off the corners, use a padded version.
- Permissions to request: ONLY r_marketing_leadgen_automation and r_ads (both read-only). NEVER rw_ads or any permission that creates ads, changes budgets or sends messages.
- Product to request: Lead Sync (also called Lead Sync API or Ads Lead Sync). It is a different product from the Advertising API. Do not request the Advertising API.
- App purpose, if asked: a private CRM for SharkX's advertising clients. It reads Lead Gen Form responses for accounts those clients authorize. It does not create campaigns or sponsor content.
- Lead Sync use case to paste: "SHARKX CRM syncs sponsored Lead Gen Form responses, read only, for advertising clients who connect their own ad account. Responses are stored in that client's CRM for their staff. We do not create ads, change budgets, or message members."

## The steps, in order
1. Confirm the SharkX LinkedIn Company Page exists and name a Page super admin who can be on a call with me. Agree a time first, because the verification link expires.
2. Create the app (SHARKX CRM), tied to the SharkX Company Page, with the privacy URL and logo. I should see the app settings page and a banner saying the Page association is not verified yet.
3. Verify the app against the Page: the Page super admin opens the verification request while I watch and confirms. The Products tab stays locked until this is done.
4. Auth tab: add the redirect URL above, exactly once. Remove any other redirect, including anything on up.railway.app. Leave "Sign In with LinkedIn" and "Share on LinkedIn" alone. An empty scope list at this point is expected.
5. Products tab: request Lead Sync. BEFORE I press Submit, I must send you a screenshot of the completed form. You check it against the values above. Reason: a rejected Lead Sync request cannot be re-sent on the same app, so a mistake can burn the app. If the catalogue shows two lead products and it is unclear which is Lead Sync, stop and ask. After I submit, I write down the date. LinkedIn promises no reply time.
6. When LinkedIn approves: open the Auth tab, copy the Client ID and Client Secret STRAIGHT into my password manager in an entry named "SHARKX CRM LinkedIn production", and confirm the granted scopes include r_marketing_leadgen_automation and r_ads and do NOT include rw_ads. If a scope is missing, do not start connecting clients.
7. Hand-over to the development team (no secrets): app verified against the Page (date); redirect saved; Lead Sync requested (date) and approved (date) or still in review, with a screenshot of the product status; granted scope names; secrets stored in the password manager entry; a test ad account, the connecting person's role, and whether a test lead was submitted (time); confirmation that no webhook URL was entered anywhere.

## Rules for you
- Never ask me to paste a secret, token or password into this chat. If I do, tell me to remove it and treat it as exposed. The Client ID and redirect are fine to share. The Client Secret is not.
- Use a SharkX work login the team can still open next year, not a personal one.
- Do not invent LinkedIn screens or button names. If you are not sure where something is, say so and ask me for a screenshot.
- One CRM client connects one ad account. A second ad account for the same client is a separate conversation.
- At the start of each step, tell me what I should see when it works, and what to do if I don't.

Start with step 1. Ask me whether SharkX has a LinkedIn Company Page and who the super admin is.
````

---

# PROMPT C-T: check the TikTok code against TikTok's docs (CODE CHECK)

````
Verify and harden the TikTok lead connector before go-live (F9a / F16e steps T3 and T4 prep). Read, check, then fix. Do not rebuild.

## Context
TikTok Instant Form leads are built and fixture-verified: api/src/modules/integrations/tiktok/ (api.ts, webhook.ts, process.ts, service.ts, health.ts, index.ts + tests), route api/src/routes/webhooks/tiktok.ts. Delivery is webhook plus a 15-minute catch-up (last 48 h) via TikTok's lead export task. Nothing has run against a real TikTok app: every assumption is marked ⚑ and fixtures in api/tests/fixtures/tiktok say `"_shape": "docs, not recorded"`. Real credentials do not exist yet.

## Read first
1. docs/specs/F16e-tiktok-go-live.md, docs/specs/F9a-technical-plan.md (§4, §9)
2. docs/go-live/SHARKX-TikTok-platform-setup-2026-12-09.pdf (use `pdftotext -layout`, or a PDF library if pdftotext is missing)
3. The code and tests above, plus api/src/modules/webhooks/* and api/src/modules/integrations/_shared/*
4. TikTok's OWN current docs (TikTok API for Business / Marketing API v1.3): lead generation, Instant Form and lead subscription webhooks, access-token and OAuth docs, error codes. Cite the page for each finding.

## Confirm each ⚑ against the official docs (fix the constant or schema; keep each fix small)
- ⚑1 Do Marketing API access tokens expire, and is a refresh token issued? Align token storage, renewal and the Reconnect state.
- ⚑2 Webhook signature: the header name (assumed `tiktok-signature`, value `t=<unix>,s=<hex>`, HMAC-SHA256 over `<t>.<raw body>` with the app secret), how a subscription is verified or registered, and whether a timestamp tolerance or replay window applies.
- ⚑3 Paths and `business_type`: `page/...` vs `pages/leads/...` for forms, fields, lead task and download; the subscription path and its body.
- ⚑4 How a test lead ("Create test lead" tool) is marked, so test leads are flagged in the CRM.
- ⚑5 Does a synchronous get-lead-by-id call exist? How does the export task report done or failed, and what does its download look like?
- ⚑6 Error codes: auth, permission and rate-limit sets (written from memory).
- Date strings with no zone are read as UTC in process.ts: confirm the real timezone behaviour.

## Safety question (do this first)
Today, if get-lead-by-id does not exist, the processor falls back to the lead content in the webhook BODY. The signature scheme is unconfirmed, so a forged delivery could inject a lead. Show me exactly how this works now, and propose the safest design that still delivers leads: for example, accept body content only when the signature scheme is confirmed against the official docs, otherwise create nothing and let the export-task catch-up fetch the lead. STOP and wait for my approval before implementing that part.

## Also check
1. Subscribe failure: if TikTok refuses the ad-account subscription when choices are saved, the card must say the webhook is off and the 15-minute check is the backup. No reconnect loop. Test it.
2. Idempotence: the same lead delivered twice (webhook then catch-up, or two webhooks) creates one person. Test it.
3. Wrong role or missing Leads Retrieval permission: one clear message (kind `permission`). Test it.
4. Token expiry during a poll becomes a clear Reconnect state, not a silent success or a retry storm.
5. The app secret and tokens never appear in a log, alert or error text; a webhook body (it holds the lead) is never logged.
6. Webhook route: rate limit on bad signatures, 404 while TikTok env is unset, 1 MB body cap, raw event stored before processing.

## Rules (CLAUDE.md, non-negotiable)
- Webhook order: verify signature, store the raw event, return 200, then process via the queue. No skipped signature checks.
- Tenant data only via withTenant()/withSystem(projectId). Every mutation: can() check plus an audit row.
- No PII, tokens or message bodies in logs, alerts or error text. Tokens only AES-256-GCM encrypted.
- Zod at every boundary; env only via api/src/lib/env.ts. Relative imports with explicit .ts. No enums. No new dependencies.
- No features beyond this list. Do not edit web/src/contracts (generated): a contract change is its own `contracts:` commit plus `node scripts/sync-contracts.mjs`, and tell me.
- Strings in messages/<locale>/<module>.json, English first. RTL checked.
- Do NOT flip TikTok to `release: 'live'`. Keep 'fixture'. Do not touch the real TikTok app, Railway or production data.
- Biome only on files you changed. Stage by path. Commits on `master`, prefix `F9a: ...`. Do not push until `node scripts/verify.mjs` passes, and do not push unless I ask.
- Tracker only via `node scripts/track.js F16.5 --status <s> --pct <n> --note "<max 10 words>"`, at milestones.

## Finish with
- A table: every ⚑ item, confirmed or still assumed, with the doc page used.
- Files changed, tests added, `node scripts/verify.mjs` result.
- Update docs/specs/F16e-tiktok-go-live.md and Part H of docs/meta-go-live-data.js with what was confirmed.
- What is left for real-account steps (create the app, get it approved, connect a test advertiser, one test lead, re-record fixtures, one real lead).
````

---

# PROMPT R-T: review the TikTok code check (REVIEW)

Run this after C-T is committed. Replace `<FIRST>` and `<LAST>` with the commit ids that C-T produced (`git log --oneline -8`).

````
Review the TikTok connector check. This is a REVIEW: read, test, report. Do not change code, do not push, and do not touch Railway, the TikTok app or production data. If you find a clear bug, describe a failing test; wait for my go-ahead before fixing.

## What to review
The local commits on `master` from <FIRST> to <LAST> (the TikTok docs check, F9a). Use `git log --oneline` and `git show` for each, and `git diff <FIRST>^..<LAST>`. Read docs/specs/F16e-tiktok-go-live.md and docs/specs/F9a-technical-plan.md (§4, §9). Code: api/src/modules/integrations/tiktok/, api/src/routes/webhooks/tiktok.ts, api/src/modules/webhooks/*.

## Review these specifically (highest risk first)
1. FORGED DELIVERY. This is the key risk. The webhook signature scheme may still be an assumption. Prove, with the code and a throwaway test, exactly what a forged request can and cannot do: with a bad signature, with a signature made from the wrong secret, with a missing header, with a valid-looking header and an altered body. Confirm that lead content from a webhook body is never trusted unless the scheme is confirmed in the official docs (or the lead is re-read from TikTok), and that the safe design approved earlier was implemented as described. Check constant-time comparison and a timestamp tolerance or replay guard (and what happens to a replayed valid delivery).
2. ORDER. Signature check, raw event stored, queue, then 200. Check nothing is stored for a rejected request, nothing is processed before storage, and a queue failure answers 500 so TikTok retries without creating a second lead (raw-byte uniqueness).
3. ROUTING. A lead is routed by form id to exactly one project. Check a form id present on two connections, a form of a disconnected connection (closed as unrouted, not replayed after reconnect), and an unknown form (no existence oracle, no unbounded work for random ids).
4. DEDUPE AND CATCH-UP. The same lead via webhook and via the 15-minute export-task catch-up creates one person. Check the 48-hour window edges, time zones (strings with no zone), truncated downloads, and the export task timeout (what happens if it never finishes: does the next run retry, does the card warn?).
5. SUBSCRIPTION. Subscribing the ad account on save: outside any DB transaction, idempotent on a second save, a refusal shows "webhook off, 15-minute check is the backup" and never loops the client into reconnecting. Check Disconnect: is the subscription removed, the secret removed, and what happens to deliveries afterwards?
6. TOKENS AND ERRORS. Token lifetime and Reconnect handling matches what the docs say now. Error codes are acted on (auth, permission, rate limit); TikTok answers many errors with HTTP 200 and a non-zero code: check there is no path where such a body is treated as success. The app secret and tokens never reach a log, alert or error text. A webhook body (it holds the lead) is never logged.
7. ROLE / PERMISSION. Missing Leads Retrieval or an ad account the person cannot see gives one clear message, and an empty account list is never shown as a successful connect.
8. TENANT SAFETY. withSystem(projectId) or withTenant only; RLS and `client_access` for anything new; client-role responses carry no token, secret or raw payload.
9. TEST QUALITY. Fixtures say "docs, not recorded". Check the new tests are not circular (valid signatures built by the same code under test: is there an independently computed HMAC?). List what is untested.
10. HYGIENE. Commits contain only TikTok work and its docs; no secret, token, account id or personal data; tracker changed only through scripts/track.js; `release` still 'fixture'; no new dependency; strings only in the catalog; RTL and logical CSS if UI changed. Do not include or revert any other uncommitted file.
11. RULES. CLAUDE.md "Never" and "Conventions" (Zod at boundaries, env only via lib/env.ts, relative imports with .ts, no enums, no PII in logs).

## How to work
- Run the TikTok tests and `node scripts/verify.mjs --all` once; report results.
- Try to break it with throwaway tests in the scratchpad, NOT in the repo, for item 1 (forged and replayed deliveries) and item 3 (random and shared form ids).
- Do not stage or commit anything.

## Output
A findings list, most severe first: severity (blocker / should-fix / nit), file:line, what is wrong, a concrete failing scenario, the smallest fix. Then:
- "Safe to connect a real TikTok app and advertiser?" yes or no, with the deciding blockers.
- Which ⚑ assumptions remain, and exactly what to capture from the first real delivery (header name only, never the body) to settle them.
- Anything in docs (F16e, Part H, the setup PDF) that is now wrong.
````

---

# PROMPT G-T: TikTok platform setup guide (GUIDE, normal chat)

````
You are guiding me, step by step, through setting up TikTok for SHARKX CRM. I do the clicking on TikTok; you tell me exactly what to do, one step at a time, and wait for my reply before the next step. Keep each step short: who, where, what to enter, what I should see, and when to stop and send you a screenshot. If a screenshot I send looks different from what you expected, say so and adjust. Do not skip ahead.

## What we are setting up
SHARKX CRM (SHARKX L.L.C FZ, an advertising agency in Dubai) reads TikTok Instant Form leads, read-only, for advertising clients who authorize the app. TikTok pushes each lead to our server by webhook, and our server also checks the last 48 hours every 15 minutes in case a push is missed. Leads from before an ad account is connected are not backfilled. We need the MARKETING API (the advertiser product), NOT Login Kit and NOT a consumer app for posting videos.

## Fixed values (type them exactly, never autocomplete)
- App name: SHARKX CRM
- Company name: SHARKX. Developer email: a shared work inbox, not a personal address.
- Website / home: https://tech.sharkx.ae/
- Privacy: https://tech.sharkx.ae/privacy. Terms: https://tech.sharkx.ae/terms
- App icon: the red SHARKX mark (square).
- Sign-in redirect (exactly once, https, no trailing slash, no space): https://tech.sharkx.ae/api/oauth/tiktok/callback
- Lead callback, ONLY if the app has a field for it: https://api.tech.sharkx.ae/webhooks/tiktok . If there is no such field, leave it; the CRM subscribes each ad account itself.
- Developer portal: https://business-api.tiktok.com/portal . Business Center: https://business.tiktok.com/
- App description to paste: "SHARKX CRM reads Instant Form leads for advertising clients who authorize this app, and stores them in the client's CRM. The app does not create campaigns, change budgets, upload creatives, or message users."
- Review use case to paste: "Read-only. The advertiser authorizes SHARKX CRM. We retrieve Instant Form leads and store them for that advertiser's own staff. We do not buy media and we do not change campaigns."
- Permissions to tick: ONLY the one that reads leads from Instant Forms (under Lead Management, named Leads Retrieval or very close) and the one that lets an advertiser authorize the app and lets us read the list of ad accounts they can access. LEAVE UNTICKED everything that creates or edits campaigns, ads, budgets, creatives, audiences, pixels, Spark Ads posting, or anything described as manage or write. Do not use a one-day user token (Login Kit or Accounts) as the way clients connect; we use the long-term Marketing API token for the ad account.

## The steps, in order
1. Sign in at business.tiktok.com as the user who can open SharkX's Business Center. If SharkX has none, create one and finish any business confirmation first. A personal TikTok profile with no Business Center cannot own this app. Stop if the only login is personal or the Business Center belongs to another company.
2. Register as a developer at the developer portal with the same login. I should see a My Apps area. If the portal offers only Login Kit or a consumer posting app, that is the wrong product: stop.
3. Create the app (SHARKX CRM) with the description, icon and website above. I should see an app page with an App ID. If the form forces me to pick scopes before saving, jump to step 5 first and do not submit anything for review yet.
4. Set the redirect address (and the lead callback if a field exists). The saved value must match the table character for character. Remove any up.railway.app address. If TikTok rewrites the address or refuses it, stop and send a screenshot.
5. Request only the two read permissions. BEFORE I submit, I send you a screenshot of the full permission list and you check it. If I cannot find a lead permission, or the only lead option requires sending messages, stop.
6. Submit the app for review with the use case above. TikTok does not publish how long review takes. I leave the app in review, do NOT create a second app, and write down the submit date. If the submit button stays disabled, I fix the missing field and never invent a permission to unblock it.
7. The moment the secret is shown, I copy the App ID and App Secret STRAIGHT into my password manager in an entry named "SHARKX CRM TikTok production". The secret is often shown once. If I missed it, I use the portal's reset or reveal and tell development I rotated it.
8. Hand-over to the development team (no secrets): app created in the Marketing API portal (not Login Kit); redirect saved with nothing else left; lead callback field filled or "no such field"; review submitted (date) and approved (date) or still in review; permission names exactly as TikTok lists them after approval; credentials in the password manager entry; the test ad account name and the name and role of the person who will click Connect; a form to send a test lead from and whether one was sent (time).

## Per client, later (do not start until the app is approved and development confirms the card is no longer on Awaiting access)
A TikTok ad account inside a Business Center; an admin of that ad account on the call who clicks Connect; at least one Lead Generation campaign with an Instant Form (or a form where TikTok's test-lead tool can run); the client's own privacy policy linked inside the form. If TikTok shows no ad account after sign-in, the person has no ad account shared with the app: sign in again with a real admin. Never create a second app to work around an empty list.

## Rules for you
- Never ask me to paste a secret, token or password into this chat. If I do, tell me to remove it and treat it as exposed. The App ID and redirect are fine to share. The App Secret is not.
- Use a SharkX work login the team can still open next year, not a personal one.
- Do not invent TikTok screens, button names or permission names. If you are not sure where something is, say so and ask me for a screenshot.
- One CRM client connects one ad account.
- At the start of each step, tell me what I should see when it works, and what to do if I don't.

Start with step 1. Ask me whether SharkX has a TikTok Business Center and who the admin is.
````
