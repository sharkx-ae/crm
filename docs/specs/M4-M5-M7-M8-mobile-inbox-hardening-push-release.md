# M5 · M7 · M4 · M8: inbox, tasks and overview; hardening; push; store release (one technical spec)
Owner: M (mobile) · Branch: **`app-changes`** (every app change lives there, nothing on `master`) · Release 5 · Parents: [M0](M0-mobile-app.md), [M0d](M0d-mobile-design.md), [M1](M1-mobile-design-and-foundation.md), [M2 + M3](M2-M3-mobile-api-signin-leads.md) · Tracker: none (items M4.1–5, M5.1–4, M7.1–5, M8.1–3 in `docs/plan-data.js`)
Written 2026-12-14. Requested and executed in one go by the owner.

## Goal and build order
One pass over four of the remaining mobile specs, in this order: **M5** (the screens people open every day) → **M7** (what can be hardened and prepared in code) → **M4** (push) → **M8** (release documents). **M6 (Arabic, French, right to left) is deliberately not built**: the owner removed it from this pass, and the app stays English only. Each spec lists what is built and verified here and what is **outside the code** (accounts, real devices, store review, native reviewers, push credentials); the plan percentages are set from that and never from the intention.

## Decisions and approvals

**Decided by Vansh on 2026-12-28:** the push findings M22-06, 07, 08, 11, 12 and M23-09, 44 are fixed now; push stays switched off. One migration is allowed for them, only if a fix needs it, and additions only: no drop, rename or changed column.

| # | Question | Decision |
|---|---|---|
| D1 | Branch | Everything on `app-changes`. The branch does not touch `master`; merging it needs the rebase or the revert-of-the-revert described in the last hand-over |
| D2 | M4 was parked on 2026-12-13 ("do not start, needs approval to unpark") | The owner named M4 in this request and asked for it to be executed: **treated as the approval to unpark.** Push stays off until a build with credentials sends one (D12) |
| D3 | Dependencies (approval is the request; this is the whole list) | `expo-screen-capture` (M7: hide the app in the app switcher), `expo-notifications` (M4). Nothing else: no i18n library, no haptics, no chart library, no state library |
| D4 | M5 api | Seven more `/m/v1` routes, each a copy of a web route with the same `can()` action, audit and schemas (the parity test and the coverage sentinel are extended): inbox summary, chats, thread, mark read, tasks list, task done, overview |
| D5 | Tasks scope | Per client project, like the web (the project chip chooses it), staff only (`task.manage`); a client user has no Tasks tab |
| D6 | Inbox is read-only | No reply box (SOW: no WhatsApp sending). Opening a chat marks it read (a per-user marker, audit none, as on the web) |
| D9 | Push payload | Generic text and ids only ("New lead", "New message", "Task due" and `{ kind, projectId, refId }`): **never a name, a phone number or a message body** |
| D10 | Push dispatch | A cron worker job (`push.dispatch`, every minute) sends the not-yet-pushed bell rows of the last 10 minutes (read one client project at a time, as `conversion.sweep` does), one per recipient phone, and leaves a row for the next minute only when Expo could not be reached; muted users, quiet hours and users with no device are marked handled, not retried. Nothing hooks into `notifyTx`, so no web or worker path changes behaviour |
| D11 | Database | One migration, `device_tokens` and `push_prefs` and `notifications.pushed_at`. The two new tables belong to a person, not to a client project (no `project_id`), so they are **system-only by grants** like `sessions` and `trusted_devices`, not tenant tables with RLS and a `client_access` row. Generated on a base with no newer migrations on `master` (checked), after which anyone adding a migration must regenerate theirs |
| D12 | Push credentials | Expo push service from the worker (plain `fetch`, no SDK). A real send needs a development or release build with FCM (Android) and APNs (iOS) credentials: **Expo Go on Android cannot receive push since SDK 53.** Verified here with a fake Expo endpoint |

## M5 · Inbox, tasks, overview
**Api (`modules/mobile`, services through each module's `index.ts`; additive exports in `whatsapp`, `tasks`):**
`GET /m/v1/projects/:projectId/inbox/summary` · `…/inbox/chats` (tab all or unread, cursor, search of 2 or more characters) · `…/inbox/chats/:conversationId/messages` (newest first, cursor to earlier) · `POST …/inbox/chats/:conversationId/read` · `GET /m/v1/projects/:projectId/tasks` · `POST /m/v1/projects/:projectId/tasks/:id/done` · `GET /m/v1/reports/overview?projectId`.
**App:**
- **Overview tab:** two-column tiles, six at most (client: Leads 30 d, New today, Waiting for you, MQL rate, SQL rate, Median first reply; staff: the same without Waiting), one small line chart of the last 30 days, and for a client the "Waiting for you" cards that open the lead. Skeleton, empty, error, offline, pull to refresh. Staff get the client project chip.
- **Inbox tab:** chat rows (name or phone, preview, time, unread dot and count), All and Unread chips, cursor paging, search. **Chat thread** pushed: bubbles (customer on one side, the business on the other), a type label for media ("Photo", "Voice message"), "Load earlier messages", the read-only note, opens marked read. An unread count badge on the tab.
- **Tasks tab (staff):** Open and Done chips, rows grouped Overdue, Today, Later, a done control on every row (toast), **task detail** pushed (title, due in the client project's zone, the lead it belongs to, assignee, Mark as done). Overdue is an icon, a dot and text, never colour alone.
**Done when:** the three tabs show real data for a client user and for staff, a client user never gets Tasks (403 and no tab), every mobile route is requested by a test, and the plan items M5.1–M5.3 are verified; M5.4 (screen reader, Dynamic Type, touch targets on a device) stays open until a phone does it.

## M7 · Hardening and beta
**Built and checked here:**
1. **App switcher privacy:** the app hides its content in the system's app switcher (`expo-screen-capture`; iOS only). Android is not shielded: hiding the recents thumbnail there also blocks screenshots, and the owner decided for screenshots (Vansh, 2026-12-30), so customers' names and numbers can show in both.
2. **No console output in app code** (a fourth lint check, `check-no-console`): no token, no body, no PII can reach a log or a crash report; no crash-reporting SDK is installed.
3. **Security review (`docs/security/mobile-review.md`):** what is stored (two keystore entries and the language), what the token can do (the web session's rules), TLS (release builds refuse a non-https api and refuse the development bypass), rate limits, logs, what a lost phone means (disable the user on the web), and the findings.
4. **Smoke flows** (`app/.maestro/*.yaml`: sign-in, mark a lead, read a chat) written for Maestro; **not run here** (Maestro and a device are not installed).
5. **Store material** (`docs/mobile/store-release.md`): listing text, privacy "nutrition" labels and Play data-safety answers, privacy policy URL, the reviewer's demo account (a seeded client user on a seeded client project), account-deletion position, screenshot list.
**Outside the code (open until done by a person):** TestFlight and Play internal uploads with SHARKX (M7.3), a real iPhone and a real Android phone, smallest screen 375 × 667, cold start under 3 s on a mid-range Android (M7.5), the Apple Developer (USD 99) and Google Play (USD 25) accounts.

## M4 · Push notifications (unparked, D2)
- **api:** schema, the migration (D11), module `push` (register and unregister a device, read and save preferences, the dispatch with a fake-able sender), routes `POST /m/v1/devices`, `DELETE /m/v1/devices`, `GET` and `PUT /m/v1/notification-prefs` (twin-less: the web has no push, so the parity test names them as the second allowed exception), job `push.dispatch` (contract, policy, registry).
- **app:** a Notifications screen in More (permission, on or off, quiet hours), registration after sign-in, **unregister before sign-out clears the token**, a tap on a notification opens the lead or the chat.
- **Rules:** no PII (D9); a user can only register or remove its own device; a token seen on a new account moves to it; `DeviceNotRegistered` deletes the token; muted and quiet-hours users are skipped; stale rows (older than 10 minutes) are never sent late.
- **Tests:** register, move, unregister, isolation between users, preferences, dispatch (sent once, skipped when muted, quiet hours, no device, error handling) against a fake Expo endpoint, the payload carries no personal text, the job is registered.
**Outside the code:** a real push to a real phone (M4.5) needs a build with credentials.

## M8 · Store release (documents; the submission is outside the build)
`docs/mobile/release-runbook.md`: release checklist, version and build numbers, staged rollout, rollback (a bad build is withdrawn in the store consoles and the api route group stays backward compatible), push key rotation, the reviewer account upkeep. **M8.1 and M8.2 (the actual submissions) are done by a person with the store accounts**; the plan keeps them open.

## Acceptance (kept honest: a box is ticked only for what was run)
Per-item state lives in `docs/plan-data.js`; the "Result" section below says what was run.

## Out of scope
Replying to chats (SOW), biometrics, offline cache, light theme, tablets, widgets, deep admin screens, creating or editing client projects, in-app purchases.

## Result (2026-12-15)
**Run and green:** api 148 files / 2,434 tests, web 83 / 1,196, app 20 files / 126 tests (typecheck, five lint checks, brand sync). The repo gate `node scripts/verify.mjs` refuses to run on this branch (it must be up to date with `origin/master`), so api, web, app and the contracts check were run directly.

**M5:** inbox, chat thread, tasks, task detail and overview are built and were checked end to end in a browser against the real api, as a client user and as staff, with no console errors. The api tests cover the seven routes, client isolation, the staff-only tasks and the route-coverage sentinel.
**M7:** app switcher shield, a no-console lint check, Android `allowBackup` off, the security review, Maestro flows (written, not run), and the store and runbook documents.
**M8:** the runbook is written.
**M4 (api):** migration `0019`, the push module, the `push.dispatch` cron job, four phone routes, and tests with a fake Expo endpoint.
**M4 (app):** sign-out removes the push registration; tap routing and quiet-hours presets; strings and api calls.

**Not done, and why**
- **M4 phone side** (registering a token, the Notifications screen, handling a tap) needs `expo-notifications`, which will not install on this machine. Its deepest file is 128 characters long and the install folder prefix is 134, so 262 in total, over Windows' 260-character limit (pnpm reports it as EPERM).
  Fix: enable Windows long paths, or move the repository to a shorter path such as `C:\crm`. For long paths, in an administrator PowerShell run `New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem" -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force`, then open a new terminal. After that, `pnpm add expo-notifications@~58.1.11` in `app/`.
  The screens that import it were deliberately not written, so nothing broken is on the branch.
- **M4.5, M7.3, M7.5, M8.1, M8.2** need credentials, store accounts and real phones.
- **M6** is not built, by the owner's decision.
