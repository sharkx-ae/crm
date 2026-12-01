# F3b · WhatsApp history sync, live ingest, linking, health
Owner: A (Alex) · full stack (web + api + db + tests) · Days 10–11 · Release 2 · Tracker: F3.3, F3.4, F3.5, F3.8 · PRD: [F3](../PRD.md#f3)

## Goal
Every message on a connected number (6-month history and live, both sides) is stored once and linked to the right contact and lead.

## Acceptance criteria
- [ ] History: last 6 months imported once. Meta allows one **request** within 24 h of onboarding; the chunks may arrive after that. There is no cursor to resume from: Meta pushes the chunks, a crashed request is retried from its attempt markers, and a stored row is replayed idempotently. Groups excluded. A missed request window shows "Reconnect needed". Fixture-verified; a real import is T14.
- [ ] Both sides tracked live (customer messages and messages sent from the app); duplicate deliveries never duplicate messages. Fixture-verified; a real number is T14.
- [x] A live chat from an unknown number creates contact + lead (source WhatsApp); a known number attaches to the contact's open lead. A history import, and a chat the business opens first, create the contact and the conversation only — no lead. Fixture-verified.
- [ ] Disconnect, lost permission or ~14-day app inactivity shows Needs attention + alert email, with a reconnect path (same QR step). Fixture-verified; a real disconnect is T14.

## Data model / API / job changes
- `recordMessage()` (CONTRACTS §4) → wa_conversations, wa_messages. `origin` is the mode. A live unknown number → `ingestLead` (source whatsapp). History, and a business-first chat, do not create a lead (`leadId` null).
- `wa.history.sync` job: payload `{ numberId, cursor? }` with `cursor` reserved and unused (Q8). Meta pushes the chunks after one request per step. The request must be sent within 24 h of onboarding; the chunks are not required to finish inside that window. `sync_state`/`sync_pct` on wa_numbers.
- Health: `health({ projectId, integrationId })` is the database read F14a may run every 5 min (worst number, plus token expiry). `refresh({ projectId, integrationId })` is the Graph probe, about once an hour, and it must not raise a second alert for a change an `account_update` already sent. Disconnect, inactivity, a rejected token or a removed permission set the number's health and send one alert email. Reconnect reuses the QR wizard step; a missed sync window also reads "Reconnect needed".
- `webhook.process` must be idempotent on the `webhook_events` row (F3a review): F3a queues with `singletonKey = row id`, but pg-boss dedupes by fixed clock-hour bucket, not a sliding window. A retry across the hour boundary can queue a second job for the same event; a retry in the same hour after the first job already failed or completed gets no job at all (`send()` returns null, which the route ignores). So the handler skips rows with `processed_at` set, and the worker also re-queues `webhook_events WHERE processed_at IS NULL` that have no live job (a periodic sweep; unprocessed rows are never pruned). Rows it cannot route are marked processed with `error`, so the table does not grow without bound.
- `emitChange('message', …)` for the inbox.
- After this spec: record per-permission screencasts and submit App Review (target end of D9).

## Files touched
- A (Alex): src/modules/whatsapp/*, src/worker/jobs/wa-*, tests/fixtures/whatsapp/*

## Dependencies
F3a, F4a (`ingestLead`).

## Edge cases
- History and echo of the same message arrive in any order → one row.
- Same customer messages two numbers of one client → one contact, two conversations.
- Sync request crashes before its marker is stored → the job retries the request. A chunk already stored is never fetched again; reprocessing the row is a no-op.
- The request is not sent within 24 h of onboarding → sync_state missed, "Reconnect needed". A sync that stalls (no chunk) is also marked missed; a chunk that arrives later is still stored.
- Lost permission or restricted account on one number → that number shows Needs attention; the client's other numbers are unaffected; its chats stay readable.
- Media → typed placeholder only.

## Out of scope
Media storage, group chats, replying.

## Test plan
- Fixture replay (history + live + echoes, shuffled) is idempotent.
- Linking tests: unknown, known-open, known-closed (Not qualified → new lead).
- Fake-clock test of the 24 h window; health alert on inactivity fixture; Needs attention on a lost-permission fixture, other numbers unaffected.
