# F16g · Snapchat go-live (OAuth app, lead webhook, first real lead)
Owner: Alex for the platform steps (SHARKX Snapchat Organization Admin needed); the Snapchat module is John's, so code changes go through him · Days 20–30 · Release none · Status: **connect tested on a real account; lead webhook built on fixtures (2026-12-09); card stays in test mode** · Tracker: F16.7 · Related: F9b, [platform setup PDF](../go-live/SHARKX-Snapchat-platform-setup-2026-12-09.pdf)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
An Organization Admin connects a client's ad account, saving a form creates that form's lead webhook, leads arrive, and the Snapchat card is Live. Snap's own assistant says no allowlist is needed; the 2026-12-09 sign-in confirmed it. The setup PDF no longer asks for an allowlist. After this build is deployed, saving a form creates the webhook at https://api.tech.sharkx.ae/webhooks/snapchat. Until that deploy, leave every form's webhook empty. Save only the one test form on the test ad account. A form that already points elsewhere is left alone.

## Lead delivery (S4) — settled
Snap's Lead Generation guide has no call that lists leads. Each form has one public webhook. Saving a form in the CRM calls `POST /v1/lead_gen/integrations/public_webhook` and seals the `hmacSecret` that comes back (AES-256-GCM, one row per form). Deliveries are `POST /webhooks/snapchat` (`https://api.tech.sharkx.ae/webhooks/snapchat`): HMAC-SHA256 of `timestamp + "." + raw body`, header `Signature`, timestamp header `t`. The raw event is stored before the lead is created. The old list-leads poll is not called. A form that already points at some other address is not overwritten (`snapchat_webhook_taken`). The card stays `release: 'fixture'` until S6.

The Measurement guide keeps Lead Gen data for 30 days and can export a CSV. That export has no lead id, so it is not used as a catch-up poll.

## Done
- Code F9.4: connect (sign in, one ad account, forms stored as `snapchat:<id>`), default mapping, the lead webhook (receiver, sealed per-form secret, processor, health when a form has no webhook), reconnect, fixtures (docs-shape, not a recorded delivery). No poll.
- Setup guide written (PDF, 2026-12-09). Redirect `https://tech.sharkx.ae/api/oauth/snapchat/callback`.
- `SNAPCHAT_CLIENT_ID/SECRET` optional in the env: unset, the card says "Awaiting access".
- 2026-12-09, S1: SHARKX Business Manager (Organization Admin) and business address set; OAuth app SHARKX CRM created in Business Manager with the redirect and icon; Client ID and secret in the password manager ("SHARKX CRM Snapchat production"); both variables set on the production api and worker and redeployed. Payment method and billing address skipped on purpose (no ads are run).
- 2026-12-09, S2: **no allowlist needed.** Snap's own assistant says the Marketing API is open to everyone with no manual review. The real sign-in test confirmed it: Connect on a test client showed the ad account SHARKX Self Service on the card, in test mode, no leads yet. No email was sent to Snap.

## Not done
| Step | What | Depends on |
|---|---|---|
| S3 | Per client: an Organization Admin of the org that owns the ad account, on the call | Client |
| S5 | On the test ad account, save one test form (the CRM creates the webhook). Send one test lead. Re-record the fixtures. Do this only after this build is on the api that Snap will call. | Deploy of this build |
| S6 | One real lead end to end; set `release: 'live'` for snapchat | S5 |

## Acceptance criteria
- [x] Lead delivery confirmed against Snap's Lead Generation guide. The webhook receiver is built and fixture-verified. A real delivery is S5.
- [x] Credentials stored; the card leaves "Awaiting access" and a real ad account connects. No allowlist is needed (Snap's assistant; confirmed by the sign-in test, 2026-12-09).
- [ ] A real lead arrives and maps; fixtures re-recorded; release flag flipped.

## Edge cases
- Tokens last about an hour and the CRM renews them; nobody pastes a token.
- A smaller role than Organization Admin cannot connect; the card explains it.
- A form that already sends leads to another address is left as it is. Remove that webhook in Ads Manager, then save the form again.

## Dependencies
F9b (code, done on fixtures), F16a (domains). The receiver `POST /webhooks/snapchat` (api, `api/src/routes/webhooks/snapchat.ts`) exists now, so it is in scope of the F15e review (S3 item 3) and the F15f webhook tests (S2 item 2). The old `/api/webhooks/snapchat` path in `F9b-linkedin-snapchat.md` is the web BFF prefix and is wrong; fix it there. Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Out of scope
Campaign management, audiences, creative upload, Snap Kit.
