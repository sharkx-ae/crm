# F12 · Technical plan (John)

Owner: B (John) · Spec: [F12](F12-routing-automation.md) · PRD: [F12](../PRD.md#f12) · Tracker: F12.1–F12.5
Written 2026-12-03 against `master` at `d701338`. Mockup: none (rule-card CSS only). Dependencies F8b and F3b are in the tree: the reminder job is the timer pattern to copy, and `recordMessage` already stores inbound and outbound times. It does not start or cancel a timer.

**Goal:** Each client can turn round-robin on or off, and a lead whose owner has not replied within N business minutes raises one bell and one email. The same timer primitive then runs a small when/then list: four triggers, four actions, a run count, and an on/off switch per rule.

## Acceptance criteria

- [ ] Auto-assignment (round-robin) configurable per client. Round-robin assigns leads to managers. It never restricts which clients a manager may open: every manager sees every client.
- [ ] Response-time alert: no reply in N min (default 15, set per client in Automation) during business hours → notify the lead's owner (a manager; bell + email).
- [ ] Simple rules: when (new lead from source, no reply N min, client marks status, unreviewed N h) → then (assign, notify, create task, move stage); enable/disable; run count.
- [ ] Business hours per client drive the timers.

## Cut line

| Tier | Ships | Tracker | Hours |
|---|---|---|---|
| **1 — today** | Per-client round-robin switch. Built-in no-reply alert (bell + email). Automation page with those two settings. Business-hour math for that alert. | F12.3, F12.5 (no-reply half) | 6 |
| **2 — next** | Rules engine, four triggers except unreviewed, four actions, enable/disable, run count, simple builder. | F12.1, F12.2, F12.4 | 6 |
| **3 — after** | "Unreviewed N hours" trigger. Builder polish (empty list, source picker, validation copy). | F12.5 remainder, F12.4 polish | 2 |

**Recommend Tier 1 only today.** The SOW line is 5 hours for all of F12. The timer, the Alex hooks, and the duplicate-alert cases already fill a day. Tier 2 is shippable the next day because Tier 1 leaves the job, the clock, and the page in place. Each tier is usable with the later tiers absent.

## 0 · Starting point (`d701338`)

| Piece | State |
|---|---|
| `api/src/modules/automation/` | `schema.ts` only. Table matches CONTRACTS §3. RLS `client_access 'none'` (`0002_roles_rls.sql`). No service, routes, or tests. |
| Round-robin | `nextManager` (`leads/assign.ts`) runs for every non-test new lead inside `ingestLeadTx` (`leads/ingest.ts`). Active managers only, `created_at, id`, per-client `assign_cursor`. Disabled, invited, client users, and the super admin are skipped. No on/off. |
| `projects.first_reply_minutes` | Column default 15. Nothing reads or writes it. F2b left the screen to this spec. |
| Business hours | Seven `{ day, open, from, to }` on the project. `projects/hours.ts` `toDailyHours` only normalises the blob. No "next open" helper. The Hours page already says reply timers use these windows and that edits apply to future timers. |
| Events | No bus. After commit today: `ingestLead` → `new_lead` notifications; `markLead` → conversion enqueue; `recordMessage` → the new-lead callback only when this message created the lead. `emitChange` is the inbox feed, too wide to subscribe to (assign and stage move emit `lead` too). |
| `automation.timer` | Payload in `contracts/jobs.ts` (`ruleId`, `leadId`, `kind: no_reply \| unreviewed`). Policy retry 3. Worker slot is empty (`registry.ts`, comment still says F9). Nothing sends it. |
| Delayed jobs | `enqueue(..., { startAfter, singletonKey })`. Only producer is `scheduleReminder`. Cancel is `boss.cancel` in `cancelReminders`; the handler re-reads the row so a missed cancel is a no-op. `singletonKey` dedupes for 1 hour by default. |
| Notify | `notifyTx` writes the bell. `email: true` is stored and does not send mail. `no_reply` is a notification kind and a bell title. No email template. Clients do not see this kind (`CLIENT_KINDS`). |
| Actions the engine will call | `assignLead`, `createTask`, `moveLeadStage` take a session and are not on their module `index.ts`. The worker has no session. |
| Settings UI | Tabs in `web/src/lib/settings/tabs.ts`: client-users, qualification, conversion, hours, stages. No automation route, no `messages/en/automation.json`. Copy the qualification page: `guardRoute('settings')`, one card, one Save, `defineAction`. |
| `automation.manage` | Already staff-only in `can()` (`contracts/session.ts`). No route uses it. |
| Tests to copy | Injected `now`, not `vi.useFakeTimers`: `tasks.test.ts` "fake clock". Audit count: `assign.test.ts`. Settings e2e: `qualification.spec.ts` + `fake-api.ts`. |

## 1 · Decisions (recommended; John approves before any build)

| # | Decision | Recommended |
|---|---|---|
| D1 | What starts the no-reply clock. | A stored live inbound message (`origin: customer`, direction `in`) linked to a non-test lead, including the message that just created the lead. History never starts a timer. A Meta, website, or CSV lead with no chat does not start one. "Unreviewed" (Tier 3) covers a lead nobody has marked. |
| D2 | Business minutes. | Closed when the message arrives: the N minutes start at the next opening. Open: count N minutes of open time, pausing at close and resuming at the next open. The job stores that absolute `startAfter`. Saving hours later does not move a job already queued. |
| D3 | Reply, cancel, restart. | A reply is direction `out`, `origin` not `history`, with `ts` after the inbound that armed the timer. It cancels the job. A new live inbound cancels and restarts from the new `ts`. The handler re-checks both, so a missed cancel sends nothing. |
| D4 | Who is notified. | The lead's owner, and only if that user is still an active manager. No owner, or a disabled owner: no bell and no email. Never fan out. One row per owner + lead + inbound `ts`. A retry finds that row and does not send again. The mail is a new template `no_reply`: client name and a link, no phone and no message body. |
| D5 | Round-robin switch. | New `projects.round_robin boolean not null default true` (migration `0014`). Off: `ingestLeadTx` does not call `nextManager` and the cursor stays. On again: the old cursor continues. A manager disabled later keeps leads they already own. `nextManager` already refuses a disabled user. |
| D6 | Job payload. | Additive `contracts:` change. Add `projectId` and `since` (ISO). `ruleId` becomes optional. The built-in alert sends no `ruleId`. Tier 2 timers send it. Tell Alex. Nothing produces this job today. |
| D7 | Where the engine is called. | Three explicit calls, after commit. Never `emitChange`. (1) `ingestLead` afterCommit, new non-test lead. (2) `recordMessage` afterCommit, live insert only — Alex's file, tell him. (3) `markLead` after a real status change. Tier 1 wires (2) only, plus cancel on outbound. |
| D8 | Loop guard (Tier 2). | Actions call `*Tx` helpers with `fromRule: true`. Those writes do not call the engine. A stage move is not a trigger. Two enabled rules on one event both run, snapshotted at the start, ordered by `created_at, id`. |
| D9 | Assign action vs the switch (Tier 2). | The action "assign" calls `nextManager` only when the lead has no owner. Round-robin on ingest already set one, so a "new lead → assign" rule does not move the cursor a second time. |
| D10 | Notify action (Tier 2). | Bell only, new kind `rule` (contract + `ALTER TYPE`, not in `CLIENT_KINDS`). Email stays on the built-in alert. Task title comes from the rule. Assignee is the active owner, else the next active manager. Due is the next opening. |
| D11 | Audit. | Settings save: `automation.settings_saved` `{ roundRobin, firstReplyMinutes }`. Rule save: `automation.rule_saved` `{ ruleId, enabled, trigger }`. No audit row when a timer fires. Both names go in `knownAuditActions` (contracts). |
| D12 | Today. | Tier 1. Tier 2 and Tier 3 stay in this plan and are not started. |

## 2 · Shared and risky (tell before the commit)

| Change | Who | When |
|---|---|---|
| `contracts:` commit: `automation.ts` shapes, `emailTemplate` += `no_reply`, job payload (D6), `knownAuditActions` += `automation.settings_saved`. Tier 2 adds rule shapes, kind `rule`, and `automation.rule_saved` in a second `contracts:` commit. Then `node scripts/sync-contracts.mjs`. | Tell Alex. Own commit. | Before T2 / before T7 |
| Migration `0014_f12_round_robin.sql`: one column, default true. Single lane. `automation_rules` already exists; no new table. Tier 2's kind `rule` is a later migration. | John. Pull --rebase before `db:generate`. | T2 |
| `api/src/worker/registry.ts`: one import of `processTimer` from `modules/automation/index.ts`, same shape as `task.reminder`. | Alex's file. Tell him, then fill the empty slot. | T5 |
| `recordMessage`: after the existing afterCommit, call `onLiveMessage` from `automation/index.ts` for an inserted non-history message. About five lines. History and duplicates stay out. | Alex's file. Tell him. | T5 |
| `leads/ingest.ts` gate on `round_robin`. John's file. | — | T2 |
| Do not edit `web/src/contracts` by hand. | — | every contracts commit |

## 3 · Design

### 3.1 Data

- `projects.round_robin` (D5). `projects.first_reply_minutes` stays the N (integer 1–240, default 15). Neither field is added to `projectDetail`, so a client user never sees them.
- `automation_rules` unchanged in Tier 1. Tier 2 writes `trigger`, `conditions`, `actions`, `enabled`, `run_count`. Order is `created_at, id`. No `updated_at`.
- Job `automation.timer`: `{ projectId, leadId, since, kind, ruleId? }`. `since` is the inbound timestamp the alert is waiting on.
- Notification kind `no_reply` already exists. Ref is the lead id. The "already sent" check is `(project, user, kind, ref, created_at >= since)`.

### 3.2 API

| Route | Body | can() | Audit |
|---|---|---|---|
| `GET /projects/:id/automation` | — | `automation.manage` | none |
| `PATCH /projects/:id/automation` | `{ roundRobin, firstReplyMinutes }` | `automation.manage` | `automation.settings_saved` |

Tier 2 adds `GET/POST /projects/:id/automation/rules` and `PATCH /projects/:id/automation/rules/:ruleId` (toggle, edit, disable). Same action. A client on their own project gets 403. A client naming another project gets 404. Staff pass. Test leads never arm a timer and never match a rule.

`onLiveMessage({ projectId, leadId, direction, origin, ts })` runs after commit, under `withSystem`. Inbound arms `scheduleNoReply`. Outbound calls `cancelNoReply`. The handler `processTimer(data, { now })` re-reads the lead, the conversation times, and the project hours.

Clock: `nextFireAt(now, minutes, hours, zone)` in `modules/automation/hours.ts`. Pure. Tests pass a `Date`. This matches the repo: no `vi.useFakeTimers` in api tests.

### 3.3 Web

`settings/automation/page.tsx` copies qualification: `guardRoute('settings', projectId)`, load, one form. Tab `{ slug: 'automation', labelKey: 'tab.automation' }` after Hours. Strings in `messages/en/automation.json`, added to `MESSAGE_MODULES`.

- **Loading:** `loading.tsx` skeleton of the card.
- **Error:** a failed load hits the shell `error.tsx`.
- **Empty:** none in Tier 1. The two fields always have the column defaults. Tier 2 list empty state: "No rules yet."
- **Client:** the settings layout already turns into not-found. The stubbed spec asserts that URL.
- One primary Save. Switch + minutes. Help line points at Business hours for the windows.

Tier 2 builder is a second card on the same page: trigger, the one condition that trigger needs (source, N minutes, status, N hours), action, the one field that action needs (stage, task title). Enable switch and run count are read-only text. Four triggers and four actions only.

### 3.4 Permissions and audit

`automation.manage` (staff). The page guard stays `project.update` via `guardRoute('settings')`. The action and the route declare `automation.manage`. Audit meta never includes a phone, a message, or a name of a lead.

## 4 · Tests

Api, injected clock (`now: new Date('…')`), Dubai unless the case says Casablanca:

- Friday 17:50, close 18:00, N = 15 → Monday 09:05. Friday 19:00 (closed) → Monday 09:15. Saturday closed is skipped. A 02:00 message on an open day → 09:15 that day. One Casablanca case so the zone is not hardcoded.
- Round-robin off: owner stays null, `assign_cursor` unchanged. On: the existing turn test still passes, and a disabled manager is never chosen. Turning the switch back on continues from the stored cursor.
- Each armed inbound: one job whose `startAfter` equals `nextFireAt`. Outbound before that instant: handler returns without a notification. Handler at the instant: one `no_reply` bell for the owner, one `email.send` with template `no_reply`. A second run of the same job: zero new rows. Client user: zero rows. No owner: zero rows. Test lead: no job.
- Hours saved after the job was queued: `startAfter` stays the old instant.

Tier 2, on a fresh project with two managers and two stages:

- One test per trigger × action that Tier 2 ships (3 × 4). `run_count` goes 0 → 1. A disabled rule stays 0. Two rules on one new lead both run, in `created_at, id` order.
- Loop: a rule whose action is move stage runs once. `run_count` is 1. The stage event does not enter the engine again.
- Assign action on a lead round-robin just owned: cursor does not move (D9).

Tier 3: unreviewed arms on a new lead still in `new`; a mark before the deadline sends nothing; N hours pause across a closed night the same way N minutes do.

Playwright `stubbed`, `automation.spec.ts`: staff opens the tab, turns round-robin off, sets 30, saves, reloads, sees 30. A client opening the URL gets not-found. Fake api parses the new contract. Tier 2 adds: empty list, add one rule, toggle it, see the run count stay 0 in the stub.

## 5 · Steps

Each step is at most an hour, ends green (`node scripts/verify.mjs`, `--all` when web changed), and is not pushed until you say so. Tracker: `F12.3` and `F12.5` to `now` at T3; Tier 1 done marks `F12.3` done and `F12.5` at 50. `F12.1` starts at T7.

| Step | What | Files | Tests | AC |
|---|---|---|---|---|
| T1 | Contracts for the settings response, the patch, `no_reply` template, job fields, audit action. Sync. | `api/src/contracts/automation.ts`, `jobs.ts`, `audit.ts` | `web-shapes.test.ts` | settings half of AC1, AC2 |
| T2 | Migration `round_robin`. Gate `nextManager`. GET/PATCH service and route. | `projects/schema.ts`, migration `0014`, `leads/ingest.ts`, `modules/automation/{service,routes,index}.ts`, `app.ts` | ingest: off leaves the cursor; route audit one row; client 403/404 | AC1 |
| T3 | `nextFireAt`. | `modules/automation/hours.ts` | `hours.test.ts` the boundary cases in §4 | AC4 |
| T4 | Schedule, cancel, handler, email template. Idempotent bell. | `modules/automation/timer.ts`, `lib/email/templates/no-reply.ts` | `timer.test.ts`: reply, retry, no owner, test lead, disabled owner | AC2 |
| T5 | Tell Alex. Registry handler. `onLiveMessage` from `recordMessage`. | `worker/registry.ts`, `whatsapp/record-message.ts`, `automation/index.ts` | one live inbound arms a job; history does not; outbound cancels | AC2, AC4 |
| T6 | Automation tab, form, strings, loading skeleton, stubbed e2e. | `settings/automation/*`, `automation-form.tsx`, `lib/data`, `lib/actions`, `messages/en/automation.json`, `tabs.ts`, `fake-api.ts`, `automation.spec.ts` | e2e save + reload; client not-found | AC1, AC2 |
| T7 | Second contracts commit: rule shapes, kind `rule`, `automation.rule_saved`. | `contracts/automation.ts`, `common.ts` | shapes test | AC3 |
| T8 | Engine. Snapshot, order, `fromRule`, `run_count`. | `modules/automation/engine.ts` | two rules; disabled; loop | AC3 |
| T9 | `assignTx` / `createTaskTx` / `moveStageTx` / notify, system actor, exported from each `index.ts`. | `leads`, `tasks`, `pipeline`, `notifications` | the 3×4 pairs | AC3 |
| T10 | Rule routes. Wire ingest and `markLead` after commit. | `automation/routes.ts`, `leads/ingest.ts`, `leads/status.ts` | run count through the route; status trigger | AC3 |
| T11 | Builder card on the same page. Stubbed add + toggle. | `automation-form.tsx`, `automation.json`, `fake-api.ts`, e2e | empty, add, toggle | AC3 |
| T12 | Unreviewed arm + cancel on leaving `new`. | `timer.ts`, engine | deadline across a closed night; mark cancels | AC3, AC4 |
| T13 | Builder: source multi-select, N fields, validation toasts. | `automation-form.tsx` | component test | AC3 |

T1–T6 are Tier 1. T7–T11 are Tier 2. T12–T13 are Tier 3. Stop after T6 unless you say otherwise.

## 6 · Done

Tier 1 is done when the first, second, and fourth acceptance criteria pass for the built-in alert (the third waits for Tier 2), `node scripts/verify.mjs --all` is green, and the §4 Tier 1 tests are green.

```
node scripts/verify.mjs --all
```

Web UI steps also run `pnpm build` in `web`. Push only after `git pull --rebase` and your OK. No `db:migrate` against production from a laptop.

## 7 · Edge cases (spec + the five risks)

- **Outside hours.** D2. Proven by `hours.test.ts`, not by a live wait.
- **Reply before the timer.** Cancel, and the handler no-ops if the cancel lost the race. One test calls the handler after an outbound with the job still "queued".
- **Two rules, one event.** Both run, `created_at, id`. Snapshotted, so a rule cannot pull another rule into this pass.
- **Loops.** The engine is not hooked to `emitChange` or to its own stage move. The loop test fails if `run_count` becomes 2.
- **Round-robin fairness.** Disabled and invited managers stay out (`ingest.test.ts` already). The new test is the off switch, and "back on continues from the cursor". A disabled owner is not a notify target.
- **Duplicate alerts.** The existing-row check plus the email `singletonKey` (`no-reply-email:${leadId}:${since}:${userId}`, window 1 day). Retry limit 3 must still send one mail.
- **Test leads, history, duplicates.** No job.
- **Size.** Tier 1 is the cut. The rules engine is the next commit series, not today's.

## Tell Alex (before T5, and before the T1 contracts commit)

1. `contracts:` commit adds `no_reply` to `emailTemplate`, optional `ruleId` plus `projectId` and `since` on `automation.timer`, and `automation.settings_saved`. No change to `recordMessage`'s return value.
2. `registry.ts` gains a handler import from `modules/automation/index.ts`. The empty slot's comment says F9; the consumer is F12.
3. `recordMessage`, after the notification callback, calls `onLiveMessage` for an inserted message whose origin is not `history`. John owns that function. History, duplicates, and collisions do not call it.
4. No edit to WhatsApp tables. The timer reads `last_inbound_at` / `last_outbound_at` and the message `ts` under `withSystem`.

## As built

Written 5 Dec 2026, after the build. All three tiers shipped (T1 to T13); this section records what differs from the plan above.

**Tier 1 (T1 to T6).** As planned: `projects.round_robin` (migration 0014, default on), `projects.first_reply_minutes` as N, `GET` and `PATCH /projects/:id/automation`, `nextFireAt` for business minutes, the `automation.timer` job armed by a live inbound message and cancelled by an outbound one, one bell and one `no_reply` email to the lead's active owner, and the Settings > Automation card.

**Tier 2 (T7 to T11).**
- Contracts: `createAutomationRuleRequest`, `automationRule`, `automationRulesResponse`, `patchAutomationRuleRequest`; four triggers (`new_lead`, `no_reply`, `status_changed`, `unreviewed`), four actions (`assign`, `notify`, `create_task`, `move_stage`), exactly one action per rule. Notification kind `rule`, staff only (migration 0015, `ALTER TYPE`). Audit action `automation.rule_saved`.
- Engine (`api/src/modules/automation/engine.ts`): snapshots the enabled rules at the start of a pass, runs them in `created_at, id` order, increments `run_count` once per run, and never re-enters from its own actions (loop guard, D8). Test leads never match.
- Actions call the lead, task, pipeline and notification modules through their `index.ts`. Assign only takes a lead that has no owner (D9). Notify is a bell to the lead's active owner (kind `rule`, D10).
- Routes: `GET` and `POST /projects/:id/automation/rules`, `PATCH /projects/:id/automation/rules/:ruleId` (toggle or edit). `automation.manage`; a client user cannot reach any of them.
- Web: a rules card on the Automation page with an empty state, add form, enable switch and run count.

**Tier 3 (T12 and T13).** The `unreviewed` trigger counts N open business hours (1 to 168). It arms when a lead arrives, including CSV imports, and is cancelled when someone marks the lead. The builder lets a `new_lead` rule name several sources and says which field was rejected and why.

**Differences from the plan.**
- Per-rule rollback: a failed rule leaves no partial writes and the next rule still runs. Added in review.
- Round-robin assignment locks the client row, so two simultaneous leads cannot take the same turn. Added in review.
- `sources` is a non-empty list of unique sources on every `new_lead` rule (the plan had one source in tier 2).

**Not done or not verified here.** Automatic proof that a real WhatsApp, Meta or Google lead reaches a rule needs live platform data. The tests cover the engine, the actions, the timers and the routes on seeded data.

**Tell Alex.** Contracts (rule shapes, notification kind `rule`, audit action), migrations 0014 and 0015, and the lead, task, pipeline, notification and CSV files the rules call.
