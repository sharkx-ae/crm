# R10 · WhatsApp history-sync refusal: no emails, "Needs attention" instead
Owner: A (Alex) (touches `whatsapp/sync.ts` and `health.ts`) · full stack (api + contracts + web text + tests) · Est. 2 h · No tracker id (do not run `track.js`) · No migration

## Goal
When Meta refuses a number's history-sync request, nobody gets an email. The number shows as **Needs attention** to the super admin (Clients "Connections to fix" and the integrations card) and clears by itself.

## Why
On 2026-12-19 one number made 736 failed Meta calls in 15 hours. `watchSyncs` re-queued it every 10 minutes for 24 hours, and each failed job sent an alert email (16 to 32 emails). R9 (`7b64bd9`) slowed the retries and limited the email to the first 20 minutes. This spec removes the email completely and puts the problem on the dashboard.

## Rules
1. **No email** for sync refusals. Remove the `reportError` calls with fingerprints `wa.sync:history_refused` and `wa.sync:contacts_failed` in `api/src/modules/whatsapp/sync.ts`. Keep a log line with the Meta error code and kind only (never message content or tokens).
2. **Flag once.** On the first history refusal after connecting, set the number's health to `needs_attention` with a new reason `history_not_accepted`. Retries never flag again.
3. **Silent transition.** The flag must not raise the bell notification or the alert email that `applyHealthTransitions` sends when a number gets worse. The dashboard is the only place it shows. Keep the audit row and the `health` feed row.
4. **Auto-clear.** The flag clears when history starts arriving for the number (first history webhook processed) or when the number is reconnected.
5. **Real outages still email.** Worker down, Meta down, token and permission errors keep their current alerts (since 2026-12-24 code 10 on `smb_app_data` counts as a plain refusal: Meta sent it for a number whose permissions were in place). Only plain `rejected` 4xx answers to `smb_app_data` (already returned as `refused` by `step()`) are silenced.
6. Retry spacing from R9 (`retryGapMs`: 10 min, 1 h, 6 h) stays.

## Work
- `api/src/contracts/whatsapp.ts`: add `history_not_accepted` to `waHealthReason`. Own `contracts:` commit, then `node scripts/sync-contracts.mjs`. Tell John (web copy).
- `web/messages/en/integrations.json`: `integrations.whatsapp.healthReason.history_not_accepted`, for example "WhatsApp did not accept the history import. Chats still arrive, older ones may be missing." Arabic and French at the freeze.
- `api/src/modules/whatsapp/sync.ts`: drop the two reports; on the first refusal call the health flag.
- `api/src/modules/whatsapp/health.ts`: support a silent transition (no bell, no email) for this reason; clear on history arrival and on reconnect.
- No new `can()` action: this is system work with no person acting. Audit row stays as today.

## Done when
- A refused history request sends no email and creates no `error_log` alert row for it.
- The number appears in Clients "Connections to fix" with the new reason on the integrations card.
- A second refusal does not change anything.
- The flag disappears after history arrives or after reconnect.
- A real Meta outage (5xx, timeout, token error) still sends its alert.

## Tests
- `api/tests/http/history-request.test.ts`: refusal sends no alert; first refusal flags, second does not; 5xx still reports.
- `health` tests: silent transition raises no bell and no email; clear on history arrival; clear on reconnect.
- Web: integrations card shows the reason text (one component test).
- Gate: `node scripts/verify.mjs` (known failing tests that are not part of this: `session.test.ts` action count, `r1-route-isolation` route coverage, three TikTok health tests).

## Out of scope
- Making code 4 (app request limit) back off for longer.
- Alerting at the `missed` step.
- Arabic and French strings (batch at freeze).
