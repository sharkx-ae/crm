# F16b · WhatsApp go-live (Tech Provider, App Review, first real number)
Owner: Alex (SHARKX supplies numbers and owners) · Days 19–30 · Release none · Status: **Meta approved 2026-12-18; two numbers connected; six-month history not yet proven** · Tracker: F16.2 · Related: F3a, F3b, F3c, [meta-app-review-whatsapp](../meta-app-review-whatsapp.md)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
A client can connect a real WhatsApp Business app number by QR, six months of history and live messages arrive, and the WhatsApp card moves from the test-mode mask to Live.

## Done
- Code F3.1 to F3.8: Embedded Signup v5 QR path, webhook receiver with signature check, history sync, live both-side messages, chat linking, inbox, assign and notes, number health. All fixture-verified.
- E1 submitted 2026-12-08: `whatsapp_business_messaging` and `whatsapp_business_management`, with both videos (API Setup send; template created and submitted) and written descriptions (read-only CRM, no sending).
- First real connect attempt 2026-12-08: the card opens and the Meta popup starts with the right app. Meta refused a Business-app number with error **3441107** ("partner app not set up yet to connect WhatsApp Business app numbers"). Expected before Tech Provider and Advanced access. Not a CRM bug. Do not retry, and do not use the virtual-number or Cloud API option (the CRM is QR-only and refuses `FINISH`).

- **2026-12-18:** Meta approved `whatsapp_business_messaging`, `whatsapp_business_management` and `public_profile` (E1); the app is Published. Error 3441107 is gone. Two Business-app numbers connected by QR on the SHARKX client project (D3, and the second number on the same client). All five webhook fields are subscribed (`messages`, `account_update`, `history`, `smb_app_state_sync`, `smb_message_echoes`); `history` was switched on this day. Live messages from both numbers are stored in production.
- **Open after that:** +971 shows Syncing 0% (Meta accepted the request, no history chunk arrived, the `history` field was off then). The second number was refused with Graph error 4 (rate limit) and shows Disconnected. Plan: re-link +971 with history on and allow history; reconnect the other later.

## Not done
| Step | What | Depends on |
|---|---|---|
| E1 | ~~Meta approves both permissions~~ Done 2026-12-18 | |
| B5 | Tech Provider approved (needs E1) | E1 |
| B7 | Embedded Signup configuration and both web variables | Alex |
| D0 | Two Business-app numbers, 7+ days active, app 2.24.17 or later, owners present with phones | SHARKX |
| D1 | Owners added as Testers or Developers (only app-role users can connect until review passes) | Alex |
| D2 | A test client (never a real client). A "Marina" test client was already used for the 2026-12-08 attempt: reuse it or create "SHARKX test", and record which | Alex |
| D3 | ~~Real connect of number one~~ Done 2026-12-18 (history not proven, see D5) | |
| D4 | Second number connected on the same client (done 2026-12-18). Still to test: same number on a second client is refused ("already connected to another client") | D3 |
| D5 | Real checks: history reaches done within 24 h; customer message and owner echo each appear once; a new chat becomes a lead; health alerts | D3 |
| D6 | Copy real payloads (messages, history chunk, echo, account_update) into `api/tests/fixtures/whatsapp` with numbers and names replaced by fakes | D5 |
| E3 | After Meta confirms access verification, delete `META_ONBOARDING_LIMITED` on the api | Meta |
| E4 | After D5 passes, set `release: 'live'` for whatsapp in `hub/registry.ts` and ship it | D5 |
| Support | Ask Onboarding support whether a read-only platform can use Coexistence sooner | Alex |

## Acceptance criteria
- [x] Meta approves the two permissions (2026-12-18). [ ] Tech Provider status confirmed on the Become a Tech Provider page.
- [ ] One real number connected by QR on a test client; history sync done within 24 h.
- [ ] Customer message and owner echo each stored once and linked to the right lead.
- [ ] Real payloads recorded as sanitised fixtures; fixture suite still green.
- [ ] Release flag flipped; hub shows Live, no Test mode ribbon.

## Dependencies
F3b (code), F16a (app, webhook, Tech Provider, Embedded Signup configuration). Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Edge cases
- WhatsApp limits (ARCHITECTURE §7): one history request per onboarding, within 24 h; the app must be opened every 13 to 14 days or the link drops; groups not synced.
- Review rejection: read the reason, adjust descriptions or video, resubmit; do not create a second app.
- Number owner unavailable: connect is blocked; do not use a client's real number for testing.

## Out of scope
Sending WhatsApp from the CRM, templates, auto-replies (SOW out of scope), unofficial WhatsApp tools.
