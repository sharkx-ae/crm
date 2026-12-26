# F12 · Routing and automation
Owner: B (John) · full stack (web + api + db + tests) · Days 17–17 · Release 3 · Tracker: F12.1, F12.2, F12.3, F12.4, F12.5 · PRD: [F12](../PRD.md#f12)

## Goal
Leads are routed automatically, slow replies raise alerts, and simple when/then rules run per client.

## Acceptance criteria
> **Changed by [R16](R16-client-owners-and-b2b.md) (2026-12-25):** owners are the client's own users. The round-robin among managers below is replaced by: one active client user gets the lead, otherwise it is unassigned.

- [x] Auto-assignment (round-robin) configurable per client.
  - Round-robin assigns **leads** to managers. It never restricts which clients a manager may open: every manager sees every client.
- [x] Response-time alert: no reply in N min (default 15, set per client in Automation) during business hours → notify the lead's owner (a manager; bell + email).
- [x] Simple rules: when (new lead from source, no reply N min, client marks status, unreviewed N h) → then (assign, notify, create task, move stage); enable/disable; run count.
- [x] Business hours per client drive the timers.

**Status, 5 Dec 2026:** built and covered by automated tests (api and web) and the stubbed e2e. Shipped in three tiers: the round-robin switch, the built-in no-reply alert and Settings > Automation (tier 1); the rules engine with four triggers and four actions, enable/disable and run count (tier 2); the "unreviewed N hours" trigger and the source picker with field errors in the builder (tier 3). As built, a rule has one trigger and one action. A rule that fails rolls back on its own and the next rule still runs. Round-robin assignment locks the client row, so two leads cannot take the same turn. See [the technical plan](F12-technical-plan.md#as-built).

## Data model / API / job changes
- automation_rules (`automation.manage`); engine subscribes to lead created, message in, statusChanged.
- `automation.timer` delayed jobs (no_reply, unreviewed) honouring business hours; cancelled when the condition clears.
- Actions call existing services: assign (leads), notify, create task (tasks), move stage (pipeline). run_count increments.
- Rules page: list, toggle, simple builder with the four triggers and four actions only.

## Files touched
- B (John): src/modules/automation/*, src/app/[locale]/(app)/p/[projectId]/settings/automation/*, messages/en/automation.json

## Dependencies
F8b, F3b.

## Edge cases
- Message arrives outside business hours → timer starts at next opening.
- Reply arrives before the timer → timer cancelled, no alert.
- Two rules on one event → both run, order by creation.
- Rule loops (move stage triggering itself) prevented: rules don't trigger on their own actions.

## Out of scope
WhatsApp reminders to clients, multi-step workflows, custom code actions.

## Test plan
- Timer tests with fake clock across business-hour boundaries.
- Each trigger × action pair on seed data; run_count updates.
