# F9b · LinkedIn and Snapchat
Owner: B (John) · full stack (web + api + db + tests) · Days 21–21 · Release 4 · Tracker: F9.3, F9.4 · PRD: [F9](../PRD.md#f9)

> Ownership changed: B (John) builds this feature end to end, web and api. Where "Files touched" below splits files between A and B, read it as a list of paths only.

## Goal
LinkedIn Lead Gen Forms and Snapchat lead ads deliver leads through the shared adapter, fixture-verified now.

## Acceptance criteria
- [x] Per platform: connect, account/form selection, lead retrieval (webhook or polling), mapping, health, reconnect. (LinkedIn and Snapchat: sign in, ad account, forms, default mapping, polling every 15 minutes, health, reconnect. Polling only, plan D1.)
- [x] Each passes its fixture suite. A platform without access shows "Awaiting platform access" and is verified live when access arrives. (Shared contract test for all five adapters; both cards read Awaiting access until their credentials are set. **Live verification is still open**: it is the go-live checklist, plan §10.)

## Data model / API / job changes
- LinkedIn: Lead Sync API, oauth → select (ad account, forms) → mapping; polling job (notifications if granted) → `ingestLead` (source linkedin).
- Snapchat: Marketing API, oauth → select (ad account, forms) → mapping; webhook `POST /webhooks/snapchat` (api route; built, see F16g) or polling → `ingestLead` (source snapchat).
- integrations.mode awaiting until access is granted.

## Files touched
- A (Alex): src/modules/integrations/linkedin/*, src/modules/integrations/snapchat/*, api/src/routes/webhooks/snapchat.ts, tests/fixtures/{linkedin,snapchat}/*

## Dependencies
F9a.

## Edge cases
- LinkedIn access pending (no SLA) → Awaiting, logged in dependency log.
- Snapchat user lacks Organization Admin → clear error at connect.
- Poll window gaps after downtime → backfill from last cursor.

## Out of scope
Conversion feedback to LinkedIn/Snapchat, spend.

## Test plan
- Shared adapter contract test passes for both.
- Fixture replay idempotent; backfill test after a simulated gap.
