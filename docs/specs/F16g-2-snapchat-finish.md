# F16g-2 · Snapchat finish (verify, push, deploy, first real lead, go live)
Owner: Alex (a SHARKX Snapchat Organization Admin is needed for the real-account steps) · Status: **code and review fixes are on `origin/master`; not yet released to `main` or deployed; no real delivery yet (2026-12-10)** · Tracker: F16.7 (no new tracker id) · Related: [F16g](F16g-snapchat-go-live.md), F9b, [prompt run book](../go-live/PROMPT-RUNBOOK.md)

This is the remaining work for Snapchat, in order. F16g holds the history; this spec holds what is left. Nothing here holds a key, token, secret or account id: those live in the password manager and Railway.

## Goal
A Snapchat lead submitted on a real lead form arrives in the CRM once, mapped, on a signed webhook; Disconnect removes our webhook; and the Snapchat card is Live.

## Where it stands (2026-12-10)
- Connect is real: OAuth app SHARKX CRM, credentials on the production api and worker, sign-in test passed on the ad account SHARKX Self Service (2026-12-09). No allowlist is needed (Snap's own assistant, confirmed by the sign-in).
- Lead delivery is built on fixtures (commits 4f88962, 2ecc7b8): `POST /webhooks/snapchat`, per-form sealed signing secret, processor, hub state `snapchat_webhook_missing`, sweep.
- Review fixes (on `origin/master`, checked 2026-12-10): bbd0819 (an unknown form is no longer checked against every project; Disconnect deletes our webhook at Snap) and a2093e5 (the card keeps Change or Reconnect as the main action beside Disconnect).
- The build added no migration.
- The legal pages (privacy and terms, English catalog) already say that saving a chosen Snapchat form registers its lead-delivery webhook. They go live with the next release.
- Still open: the whole verify has not been re-run since a2093e5; a real delivery has never happened; every ⚑ below is unconfirmed; the card is on `release: 'fixture'`.

## Sub-steps
| # | Step | Who | Depends on |
|---|---|---|---|
| D1 | Full verify after a2093e5 | Alex | — |
| D2 | Close out the review report | Alex | — |
| D3 | Pull, rebase, push to `origin/master` (**done**: both fixes are already there; push only what is new) | Alex | D1, D2 |
| D4 | Release `master` to `main`, deploy, check the deploy | Alex | D3, staging check |
| D5 | Production settings check | Alex | D4 |
| S5a | One test lead form in Ads Manager, no webhook, no spend | Org Admin | — (can start now) |
| S5b | Save that form in the CRM: webhook created, secret sealed | Org Admin with Alex | D4, D5, S5a |
| S5c | One test lead, and the checks on it | Org Admin with Alex | S5b |
| S5d | Re-record the fixtures, settle the ⚑ list | Alex | S5c |
| S5e | Disconnect check on the test form | Org Admin with Alex | S5c |
| S3 | A client's Organization Admin on a call | Client | S5e |
| S6 | One real client lead, then `release: 'live'` | Alex, Vansh | S3, S5d |
| DOC | Documents that still say the old thing | Alex | S5d |

## D1 · Full verify
`node scripts/verify.mjs --all` at the repo root. The first run passed the api suite (2192 tests) and failed 7 web tests in `hub-grid.test.tsx` (two buttons made `getByRole('button')` ambiguous). a2093e5 fixed that and the file passed alone (43 passed, 1 skipped). The full run after that commit has not happened.
**Done when:** the whole run passes, with contracts in sync and no generated contract change.

## D2 · Close out the review report
The review report (prompt R-S) had more items than the two fixes above. Each remaining item is fixed, or accepted with a one-line reason written in this spec, or turned into a follow-up. Nothing is left silently open. Check at least: the replay window on the timestamp header, the form-existence oracle (same answer and similar time for unknown form, no secret and bad signature), the saved-twice case, and a partial failure on save.
**Done when:** a list of the report's items, each marked fixed, accepted (with the reason) or follow-up, is added under "Review log" at the bottom of this spec.

## D3 · Push
Only when D1 passes and Vansh says so. `git pull --rebase`, then `node scripts/verify.mjs`, then push to `origin/master` (CLAUDE.md). No force-push. The untracked `.claude-plugin/` folder and the one-line `lastActivity` change in `tracker/tracker-data.js` are not part of these commits: leave them out.

## D4 · Release and deploy
Open the pull request `master` to `main` when `master` is green and verified on staging (CLAUDE.md). Production deploys from `main`. After the deploy, the api log must show migrations applied and the newest journal entry must match `drizzle.__drizzle_migrations` (the 2026-12-07 incident). This build adds no migration, so the check is that production is not behind.
**Done when:** the release is merged, `POST /webhooks/snapchat` exists on production (an unsigned post answers 401, not 404), and the new legal wording is live.

## D5 · Production settings
`SNAPCHAT_CLIENT_ID` and `SNAPCHAT_CLIENT_SECRET` are on the production api and worker (set 2026-12-09), not on web. `APP_URL` is `https://tech.sharkx.ae`. The address the CRM gives Snap for the webhook is `https://api.tech.sharkx.ae/webhooks/snapchat`. Do not read or print a secret to check: look at names and lengths only.

## S5a · One test form (can start today)
In Ads Manager, on the test ad account only, create ONE Lead Generation form. Do not set a webhook on it. Do not run it as a live ad, do not spend, do not send a test lead yet. If Snap pushes for a payment method or a publish, stop.

## S5b · Save the form in the CRM
Only after D4 and D5. Test client, Integrations, Snapchat, choose the ad account, choose that one form, map name, email and phone, Save. Saving creates the form's webhook at Snap (`POST /v1/lead_gen/integrations/public_webhook`) and seals the returned secret. You must be an Organization Admin. Do not open any client's forms. If the CRM says the form already sends leads elsewhere (`snapchat_webhook_taken`), remove that webhook in Ads Manager and save again.
**You should see:** the form listed with no "webhook missing" state. A developer confirms that a sealed secret row exists, without reading its value.

## S5c · One test lead, and what to check
Send one test lead. Write down the time. Use obviously fake details. Snap's documented test call may use a fixed example form id and no `is_test` flag: if so, the delivery lands unrouted, by design, and the real test must come from the real form instead.
Check, with a developer watching:
1. One lead on the test client's Leads page, source Snapchat, flagged as a test if Snap flagged it.
2. The card's last-lead time moved.
3. The same delivery sent again creates no second person (same lead id).
4. A tampered request (right form id, wrong signature) answers 401 and stores nothing. A request for a form with no secret is refused the same way.
5. Capture the header NAMES and the payload SHAPE only, with all personal data replaced by fake values. Never copy a real lead or a signature value into a file or chat.
If the first delivery is rejected, capture the header names only, do not send a second test, and adjust the one check that differs.

## S5d · Re-record the fixtures and settle the ⚑ list
Replace `"_shape": "docs, not recorded"` in `api/tests/fixtures/snapchat` with the sanitised real shapes. Settle each of these from what really arrived, and write the answer here:
- The create-webhook response uses camelCase `hmacSecret` (other Marketing API responses are snake_case).
- `is_test` appears in a real test delivery (it is not in Snap's example).
- Retry timing after a 500 (not in the guide).
- The signature algorithm matches the real delivery (the printed Go sample hash in Snap's page does not match the body printed beside it; the code implements the documented algorithm).
- Whether a timestamp tolerance should be enforced.
**Done when:** no fixture says "docs, not recorded", and each ⚑ above is marked confirmed or kept with a reason.

## S5e · Disconnect check
Disconnect the test form. Our webhook is deleted at Snap and our sealed secret is removed. A delivery for that form afterwards is refused or closed as unrouted and is not replayed after a reconnect. Reconnect and save again: a fresh webhook and secret.

## S3 · Client readiness
Per client: the person who clicks Connect is an Organization Admin of the organization that owns the ad account, on the call, with their own Snapchat login. A smaller role gets an empty list, which is not a successful connect. One CRM client connects one ad account. If the client's form already sends leads to another address, that webhook is removed first and the client agrees.

## S6 · One real lead, then Live
One real lead from a client's real form arrives once, mapped, end to end. Then `release` changes from `fixture` to `live` in `api/src/modules/integrations/snapchat/index.ts`, in its own small commit, with the tracker moved by `node scripts/track.js F16.7`. Do not tell any client that Snapchat leads are flowing before this.

## DOC · Documents to correct
- The Snapchat setup PDF (`docs/go-live`): withdraw the allowlist step, and replace "leave every form's webhook empty" with "the CRM creates a webhook when a form is saved; only the test form on the test ad account until S5c passes".
- `docs/meta-go-live-data.js` Part J (S3 to S6) and `docs/specs/F16g-snapchat-go-live.md`: record each step as it finishes.
- The prompt run book: tick S3.

## Acceptance criteria
- [x] D1 the whole verify passes after a2093e5. Passed 2026-12-11. Baseline: api 2214 passed (11 skipped), web 1104 passed (4 skipped). After the D2 tests: api 2220 passed (11 skipped), web 1104 passed (4 skipped), contracts in sync.
- [x] D2 every review item is fixed, accepted with a reason, or a follow-up.
- [ ] D3 and D4 pushed (D3 done) and released; `POST /webhooks/snapchat` answers 401 (not 404) on production for an unsigned post.
- [ ] S5b to S5c a saved test form creates its webhook; one test lead arrives once; a tampered request stores nothing.
- [ ] S5d fixtures re-recorded; the ⚑ list settled.
- [ ] S5e Disconnect removes our webhook and secret.
- [ ] S6 one real client lead; `release: 'live'`.
- [ ] DOC the PDF, the checklist and F16g match reality.

## Edge cases
- A form that already sends leads somewhere else is left as it is (`snapchat_webhook_taken`).
- A chosen form with no sealed secret shows `snapchat_webhook_missing` and never looks healthy.
- Snap keeps Lead Gen data for 30 days and has no list-leads call: a missed delivery cannot be fetched later, so a down api means a lost lead unless Snap retries. Confirm the retry behaviour in S5d.
- Access tokens last about an hour and the CRM renews them; nobody pastes a token.

## Out of scope
Campaign management, audiences, creative upload, Snap Kit, payment or billing setup, a second ad account for the same client, any change to LinkedIn or TikTok.

## Review log
Add the review report's items here under D2: item, fixed / accepted / follow-up, and the reason or commit.
- Unknown form scanned every project, and Disconnect left the webhook in place. Fixed, bbd0819.
- Card main action disappeared beside Disconnect. Fixed, a2093e5.
- Replay window: `t` has no freshness check. Accepted. Snap's guide does not document retry timing (⚑11), so no tolerance until a real delivery (S5d). A captured post can be sent again; the same bytes are one raw row and the same lead id is one person. Test: `a years-old timestamp is accepted, and replaying that delivery makes one person`.
- Missing or non-numeric `t`. Fixed. `TIMESTAMP` refuses them before any secret is used. Route test in `snapchat.test.ts`.
- Form-existence oracle (unknown form, no secret, bad signature). Fixed. `signingSecret` always does the second token read; an unknown form is read under `withSystem(null)`, which matches no row. The three cases return the same 401 body and the same number of token reads. Opening a stored secret is required to check the signature; that decrypt does not change the answer. Test: `unknown form, no secret and a bad signature are the same 401 and the same token read`.
- Saved twice. Accepted. When Snap already lists our URL and a secret is sealed, `ensureFormWebhook` returns no new secret: no second POST and the ciphertext is unchanged. Test: `saving the same form twice does not create a second webhook or replace the sealed secret`.
- Partial failure on save. Accepted. The create runs before the database write. If sealing throws, the form row and the secret roll back together and the card stays the account connection, not a healthy form. If the create fails, nothing is stored. A form row left without a secret is `snapchat_webhook_missing`. Tests in `save.test.ts`.
- `is_test` that is not a boolean failed the whole delivery. Fixed. Only boolean true is a test lead; a missing or non-boolean value stays a real lead. `process.test.ts`.
- Signatures were only checked with `signSnapchatBody`. Fixed. `webhook.test.ts` compares a hex computed with `node:crypto`. The printed Go sample hash still does not match the body beside it; the code follows the documented algorithm. S5d confirms it on a real delivery.
- Privacy and terms said the Snapchat scope was read-only and that removing access stops delivery. Fixed in `web/messages/en/legal.json` (the save registers the lead-delivery webhook; removing Business Manager access does not stop it until the webhook is deleted). Those pages go live at D4. Not edited in this pass.
- Sweep docstring omitted Snapchat. Fixed. `sweep.ts` names Snapchat in the provider list and the picker comment.
- No JSON depth cap on the webhook body. Follow-up. `parseJsonExact` is shared, outside this module. The body is capped at 1 MB and rejected requests are limited to 20 per 10 minutes.
- `form_id` smuggling and duplicate JSON keys. Accepted. Only a string selects a secret, and the signature covers the raw body, so a second key cannot be swapped in without that secret. A 16-digit integer is kept as that same digit string, not another form's id.
- Constant-time compare. Accepted. `safeEqual` hashes both sides and uses `timingSafeEqual`.
- Secret scope across clients. Accepted. `lead_forms.external_form_id` is unique, the sealed row is this project and integration (`snap_wh:<form id>`), and `integration_tokens` is `client_access` none.
- `can()` and audit on save. Accepted. The choices route requires `integration.manage`, and the save writes one `integration.choices_saved` row whose meta is counts, not the secret.
- Status `broken` still ingests. Accepted. Disconnect sets `not_connected` and deletes our webhook. A broken token must not drop a lead Snap is still sending. `process.test.ts`.
- A queue failure or a retry creates a second lead. Accepted. A 500 leaves the row for Snap to retry; the same bytes are one row; a processed row is not queued again; ingest of that lead id is one person. Route tests.
- A form with no webhook looked healthy. Fixed. `snapchatHealth` returns `snapchat_webhook_missing`. Covered by the shared health test and `a form without a secret is not a healthy card`.
- Setup PDF still says allowlist, and still says to leave every webhook empty. Follow-up. DOC in this spec, after S5d. Not a code change.
