# F16e · TikTok go-live (developer app, review, first real lead)
Owner: Alex for the platform steps (SHARKX admin for the TikTok Business Center); the TikTok module is John's, so code changes go through him · Days 20–30 · Release none · Status: **code done on fixtures; nothing set up on TikTok** · Tracker: F16.5 · Related: F9a, [platform setup PDF](../go-live/SHARKX-TikTok-platform-setup-2026-12-09.pdf)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
TikTok approves the app, a client admin connects an ad account, Instant Form leads arrive by webhook and by the 15-minute check of the last 48 hours, and the TikTok card is Live.

## Done
- Code F9.1 and F9.2: adapter on the shared connector shape, OAuth connect, one ad account, forms stored as `tiktok:<id>`, webhook plus 15-minute catch-up, health, fixtures (docs-shape, not recorded from a real lead).
- Setup guide written (PDF, 2026-12-09): addresses, redirect, permissions, what each client needs.
- Redirect `https://tech.sharkx.ae/api/oauth/tiktok/callback` and lead callback `https://api.tech.sharkx.ae/webhooks/tiktok` are fixed.
- `TIKTOK_APP_ID` and secret are optional in the env: unset, the card says "Awaiting access".

## Not done
| Step | What | Depends on |
|---|---|---|
| T1 | SHARKX Business Center and developer registration; create the Marketing API app (not Login Kit) named SHARKX CRM | SHARKX admin |
| Settings | Redirect and lead callback set; app icon, description and website | T1 |
| Permissions | Request only the lead-read and advertiser-read permissions; leave all write permissions unticked. The exact names are unconfirmed (the PDF says "Leads Retrieval, or a name very close"; data T1 says unconfirmed), so screenshot the full list before submitting | T1 |
| Review | Submit for review; length not published; write down the date; no second app | T1 |
| Secrets | App ID and secret into the password manager entry "SHARKX CRM TikTok production" **the moment the secret is shown** (PDF step 7; it is often shown once), not after approval. Development stores them in Railway after approval | App created |
| T2 | Per client: an ad account admin on the call and a live Instant Form (or TikTok's test-lead tool) | Client |
| T3 | Confirm which lead delivery works for this app (webhook subscription and the export task); adjust fixtures if the real shape differs | Approval |
| T4 | Connect a test advertiser, send a test lead, record sanitised fixtures | T2, T3 |
| T5 | One real lead end to end; set `release: 'live'` for tiktok | T4 |

## Acceptance criteria
- [ ] App approved with read-only lead permissions.
- [ ] Credentials stored in Railway; the card leaves "Awaiting access".
- [ ] One test lead and one real lead arrive and map correctly; no backfill expected.
- [ ] Fixtures re-recorded from the real payload; release flag flipped.

## Dependencies
F9a (code), F16a (production domains). Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Code check (2026-12-10)
Checked against TikTok's own pages. `release` stays `fixture`. Nothing was called on a real app.

Confirmed and applied: Marketing API tokens do not expire and no refresh token is issued ([Obtain a long-term access token](https://business-api.tiktok.com/portal/docs/obtain-a-long-term-access-token/v1.3), [Authorization FAQs](https://business-api.tiktok.com/portal/docs/marketing-api-authorization-faqs/v1.3)). Paths are `page/get/` with `business_type` `LEAD_GEN`, `subscription/subscribe/`, `page/lead/task/` (POST, status `SUCCEED` or `FAILED`), `page/lead/task/download/`, and `lead/get/` ([API reference](https://business-api.tiktok.com/portal/docs/api-reference/v1.3), [Create a lead download task](https://business-api.tiktok.com/portal/docs/create-a-lead-download-task/v1.3), [Download leads](https://business-api.tiktok.com/portal/docs/download-leads/v1.3), [Subscribe to ad account webhook events](https://business-api.tiktok.com/portal/docs/subscribe-to-ad-account-webhook-events-via-subscription-api/v1.3)). The task has no time filter, so the 48-hour window is applied to the file. A successful download is a CSV (UTC+0), not JSON. Return codes follow the [appendix](https://business-api.tiktok.com/portal/docs/return-codes-appendix/v1.3): 40001 and 40125 are permission, 40102 and 40105 are Reconnect, 40016/40100/40133 retry, 5xxxx retries. 40300 is a bad advertiser id, not a missing permission.

Safety: the lead-subscription page does not document a signature. The `TikTok-Signature` scheme is [TikTok for Developers webhooks](https://developers.tiktok.com/docs/en/webhooks-verification), a different product. The check stays fail-closed on that scheme. Lead answers (`changes`) are removed before the raw row is stored. The same bytes still dedupe to one row, because the key is the raw body. Those answers are never copied onto a lead: a refused `lead/get/` creates nothing, and the 15-minute export is the backup. A zip (a CSV over 10MB) is counted and skipped, so later forms on that connection still download. The card says that form could not be read. The zip is not unpacked.

Still needs a real account: the real lead-webhook header name, whether `is_test` appears, the `lead/get/` response wrapper, `x-lead-region` for EU or US ads, and unpacking a zip over 10MB (a zip is skipped, not read).

## Edge cases
- Rejection: TikTok's terms are unclear; keep the card on "Awaiting access" and log the dated dependency (SOW T&C 4).
- The long-term Marketing API token is used; the one-day user token is not. Confirmed 2026-12-10: it does not expire and there is no refresh token.
- A signature mismatch on the webhook means the stored secret is wrong, or the header is not the one this product sends. Do not disable the check. Do not accept lead answers from the body.

## Out of scope
Campaign creation, audiences, Spark Ads, pixel, sending messages.
