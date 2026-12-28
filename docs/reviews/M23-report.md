# M23 report: the phone app, its data and its screens

**Reviewed commit:** `cb398cf` on `app-changes` · **Date:** 2026-12-27 · Spec: [M23](../specs/M23-review-app-code-and-screens.md)

| Part | Reviewer | State |
|---|---|---|
| S1, files of Dev B | Dev A (Claude Code) | Done, findings below, nothing fixed yet |
| S1, files of Dev A (`contact-store`, `pipeline-store`, `use-move-lead`, `use-board`, `lib/clients`) | Dev B | Not started |
| S2, S3: Reports, Export, Integrations, Connections, website form, sign-in, Overview, Leads, Inbox, Tasks, Support (Dev B) | Dev A (Claude Code) | Done at `ec8b964` on 2026-12-28, findings M23-16 to M23-35, nothing fixed yet |
| S2, S3: Import leads (M18 S3, `a14d486`, `075ab9d`, `85ecc94`) and the fixes of M23-01, 02, 16, 17, 18 | Dev A (Claude Code) | Done at `723160d` on 2026-12-28, findings M23-36 to M23-44. M23-01, 02 and 18 closed; M23-16 and M23-17 still open |
| S2, S3: Menu, Pipeline, Contacts, Client projects (Dev A) | Dev B | Not started |
| S2: M1 to M9 and M12 (splash), rule by rule | Dev A | Not done: their screens were checked for S3 only |
| S4, tests of Dev B, packages, permissions, secrets | Dev A (Claude Code) | Done at `1d5f5a7` on 2026-12-28, findings M23-45 to M23-48 |
| The shared fix `8523d97` with `57001b5`, `d98feb5`, `0ea6bcb`, and M23-11 `95e54d5` | Dev A (Claude Code) | Done at `95e54d5` on 2026-12-28, findings M23-49 and M23-50 |
| S4, tests of Dev A | Dev B | Not started |

**Weights:** M23-16 and M23-17 (**Critical**) and M23-36 (**High**) were confirmed by Vansh on 2026-12-28. The others from M23-18 to M23-50 are proposed, not yet confirmed. **M17 waited for** M23-11, M23-16, M23-17 and M23-36: all four were closed on 2026-12-28.

**How it was tested:** in a browser build of the app with invented answers from a made-up api, not on a phone and not with the real api. "Read" means found by reading the code, not run.

## Findings

Weights are the reviewer's proposal. Vansh confirmed the High ones and their owners on 2026-12-27. The reviewer closes each finding after reading its fix.

| ID | Weight | File and line | What happens, and how | Proved? | Fix | Status |
|---|---|---|---|---|---|---|
| M23-01 | **High** | `app/src/lib/api/client.ts:109` | A late 401 of an old session ends the new one. Two ways: a slow request is still open at sign-out; or the sign-out call itself is answered 401, because that session had already ended on the server. The next person signs in, reaches Overview, and seconds later is back on "Your session ended" | Yes, both ways, in the whole app | Compare the token that was sent with the one in use now | **Closed** by Dev A, 2026-12-28 (`f2ddf60`). Two tests fail without the fix. Both cases run again in the whole app, and a third (sign-out during an upload): the new session stays |
| M23-02 | **High** | `app/src/app/reports.tsx:116` | Campaign names of one client project appear in the Reports filter of another. Open Reports for project A while its answer is slow, go back, switch to B, open Reports: when A's answer arrives it replaces B's list. The same line could put them there after a sign-out (read, not run). Not marked Critical: names of campaigns only, no lead, and it needs an answer slower than the switch | Yes: B's filter listed only A's campaign | Keep the list only when the project is still the open one | **Closed** by Dev A, 2026-12-28 (`9a8ec3d`). Three tests fail without the fix. Run again in the whole app: clean |
| M23-03 | Medium | `app/src/lib/session/session-context.tsx:147` | After "Try again" on the start error, the sign-in form shows while the old session is still being checked (up to 10 s). Whoever signs in then gets the old person's name and role in the Menu, or is signed out if the check is answered 401. The api still checks the real session, so no data opens | Yes, both | Show the start screen while checking, and drop an old check after a sign-in | **Open**, Dev B, only a test is missing. `8523d97` cures the harm: with a late start check, answered well or with 401, the next person stays signed in under their own name (without the rule both go wrong). But with `if (isStale(e)) return` taken out of `session-context.tsx:78` every test passes, and that line keeps the next person signed in. The sign-in form still shows during the check, now without harm |
| M23-04 | Medium | `app/src/lib/api/client.ts:90` | The time limit stops when the first part of an answer arrives. If the rest never comes, the screen loads forever and offers no retry | Yes: still waiting after 3 s with a limit of 0.1 s | Keep the limit until the whole answer is read | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `dcbc6e8`). With the timer stopped when the first part of the answer arrives, the test with a body that never ends fails. |
| M23-05 | Medium | `app/src/lib/data/use-cursor-list.ts:23` | Inbox: tap Unread while the first answer of All is slow. The late answer changes where Unread goes on, so scrolling down asks for the wrong page and chats can be missing from the list | Yes: Unread asked for its next page with the marker of All | Tie the markers to the list they belong to | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `b0d252e`). With the late answer written into the newest list's markers, the test fails (Unread asks with the marker of All). |
| M23-06 | Medium | `app/src/app/(tabs)/tasks.tsx:74` | A task that could not be finished shows its error in the success message, with a check, so it looks saved. The text says "We could not load this" | Yes, seen on screen | Use a notice or an alert | Open, Dev B |
| M23-07 | Medium | `lead-mark`, `lead-assign`, `lead-note`, `task/[id]`, `integration-disconnect`, `number-delete`, `website-key`, `ticket-status`, `support/new`, `whatsapp-connect` (all in `app/src/app`) | Closing a sheet or form while it saves can also close the screen under it, and a failure is then never told | Read here. The same pattern was proved and fixed in Dev A's screens (`cb398cf`) | `lib/nav/use-still-open.ts` | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `6497820`). All ten screens were read: none goes back, or loses a failure, after it was closed. In `nav/save-then.ts`, without the check before going back, and without the message for a closed sheet, a test fails each time. In each of the nine screens that use it, taking `saveThen` away fails its test, and so does taking the check out of `whatsapp-connect`. The tests of the screens only read their source text, and would not see a sheet that hands over a wrong `stillOpen`. |
| M23-08 | Medium | `app/src/app/support/new.tsx:58` | The question about unsaved text never appears: this version of the router no longer sends the `beforeRemove` event, so what was typed is lost without a word | Read. Dev A's own guard had the same fault: proved and fixed in `cb398cf` | `lib/nav/use-leave-guard.ts` | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `790cfc5`). The form uses `useLeaveGuard`, built on `usePreventRemove`, which the installed router does call (read in its code). With the guard taken away the test fails. The only test of this reads the source text of the screen; it does fail when the fix is taken away. It would not see a guard that is there but never switched on. The question itself needs a phone. |
| M23-09 | Medium, push is off | `app/src/lib/push/push-state.ts:4` | The push token is emptied at sign-out but not when a session ends by itself. The next person sees push as on, and the old registration stays. See M22 S3 | Read | Empty it in both cases | Open, before push is switched on |
| M23-10 | Low | `app/src/app/task/[id].tsx:34`, `:67`, `app/src/lib/data/use-move-lead.ts:45` | An answer that arrives after sign-out is written into the emptied task or lead store and stays in memory. No screen shows it to the next person | Read | A life counter as in `pipeline-store` | `task/[id].tsx`: **closed** 2026-12-28 by Dev A, the late answer now stops in the api client (`8523d97`, tests fail without it). **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `e365ac6`). The `use-move-lead` part: without the check on the board's life in `pipeline/move-lead.ts` the tests for a lead that arrives after sign-out, and for the next person's same lead, fail. Without the earlier check the 'says nothing' test fails. |
| M23-11 | Low | `app/src/lib/session/project-context.tsx:62`, `:152` | The list of stores to empty is written twice. A new store is easily forgotten in one | Read | One shared list, and a test that fails for a store that is not on it | **Closed** 2026-12-28 by Dev A. `95e54d5`: one list, read at both moments. A test fails for each of the ten stores taken off it, and for a new store that is not on it. What it does not see is in M23-46 |
| M23-12 | Low | `app/src/lib/data/task-store.ts:30` | `clear()` keeps the old time zone. Until the next list arrives, a due time could be shown in the old project's zone | Read | Reset it | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `2834565`). Without the reset of the zone in `clear()` the test fails (Asia/Dubai instead of UTC). |
| M23-13 | Low | `app/src/app/integrations/[platform].tsx:115`, `:122` | A WhatsApp number's label and last four digits travel as navigation parameters. The rule is: no name or number there | Read | Pass the id and look the rest up | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `a1e2cdb`). Only ids are passed now; both sheets look the number up and stay off until it is found. With the label passed again the test fails. The only test of this reads the source text of the screen; it does fail when the fix is taken away. It looks for `label` and `last4` only: a phone number passed under another name would not be seen. |
| M23-14 | Low | `app/src/lib/inbox/pick.ts:35` | A picked document is copied into the app's cache folder, and nothing deletes it after sending or at sign-out. The security review says nothing is written to the phone | Read. Needs a phone | Delete after sending and at sign-out | Open |
| M23-15 | Low | `app/src/components/ui/toast.tsx` | A message on screen at sign-out, or one that arrives just after, stays up to 3 s over the sign-in page. Dev A's client project messages hold a project name | Read | Empty it at sign-out | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `67a15fa`). Without `toastBus.clear()` at sign-out, and without the host's registration, the test fails. A message that arrives after sign-out is dropped by the api client. The only test of this reads the source text of the screen; it does fail when the fix is taken away. |
| M23-16 | **Critical** | `app/src/app/reports.tsx:116`, `app/src/app/export-sheet.tsx:52` | The Export sheet can share **the report of another client project under the name of the open one**. Open Reports for A while its answer is slow, switch to B, wait, press Export: the screen shows B, the file is named after B and holds A's numbers and campaign names. Within one project the same fault gives a file of the wrong period: choose 90 days, then 7 days before the first answer is there, and the screen shows 7 days while the file holds 90. Same cause as M23-02, but now the data leaves the app | Yes: a file named `Harbour-Clinic-report-…csv` held only Skyline's campaign; the screen said 7 days and the file 90 | Keep an answer only when it is the latest one of the open project, and write the file from the answer on screen. Export stays off while a new answer is on its way | **Closed** 2026-12-28 by Dev A. `9a8ec3d` cured the first three cases, `d98feb5` and `8523d97` the last one: a client user of the same project no longer gets the late staff answer, on screen or in the file (both proofs run again). Four tests of `client.test.ts` fail without the client rule, one of `reports-store.test.ts` without the store rule |
| M23-17 | **Critical** | `app/src/app/connections.tsx:71`, `app/src/lib/session/project-context.tsx:131` | A row in Connections can open, and disconnect, **the connection of another client project**. The app asks for the list of client projects once, at sign-in. One that was created later is in Connections but not in that list, so choosing it is ignored without a word and the old project stays. The title does show the old project's name, the confirm sheet names none. A tapped notification uses the same choice (read) | Yes: tapped New Client, Meta; Disconnect was sent for Skyline | When the id is unknown, ask for the list again first, and open nothing until that project is the chosen one. Pass the project's id to the connector screen, and name the project in the confirm sheet | **Closed** 2026-12-28 by Dev A. `dc13c8e`, `57001b5` and `0ea6bcb`: Disconnect goes to New Client and the sheet names it. With the old Connections screen, connector screen or Disconnect sheet put back, a test now fails for each. These tests partly read the text of the screens, so they notice an old screen put back, not every new mistake |
| M23-18 | **High** | `app/src/app/integrations/index.tsx:26`, `app/src/app/number-delete.tsx:100` | Opening Integrations with a session that has ended **crashes the screen** (blank in the browser build; a phone build has no error screen either, so the app probably closes). The person never gets the sign-in page. `/number-delete` does the same when it is opened signed out. The role is read before the session is checked | Yes. Control: with an ended session the 14 other screens go to sign-in; opened signed out, the 31 others do | Read the role inside `RequireRoute`, as `support/index.tsx` does. Add a test or a lint rule for `useMe` outside it | **Closed** by Dev A, 2026-12-28 (`6ccf2f1`). The new lint rule fails on both old screens. Both go to sign-in now, with an ended session and signed out |
| M23-19 | Medium now, **High before M16 S2** | `app/src/app/setup-fields.tsx:70`, `:106` | Going back while "Check fields" is saving **empties the field mapping of every form not saved yet**. Closing the screen clears the drafts, and the save goes on with an empty one. New leads from those forms then arrive without name, phone and email as such: these end up among the extra answers. No button leads here yet, only a link | Yes: form 1 saved, forms 2 and 3 were sent `{}` | Take a copy of all drafts before the first save, and never send a mapping for a form without a draft | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `7eb9b29`). With an empty mapping sent for a form without a draft the test fails. The test that empties the drafts during the first save passes with the fix; with `saveMappings` taken out of the screen, the test that reads its text fails. |
| M23-20 | Medium, **before push is switched on** | `app/src/app/website-form.tsx:70` | With the website form open, a tapped notification of another client project changes the project under it. The form then shows the new project's key with the old project's site addresses, and Save writes them to the new project: its own site can no longer send leads | Yes, with the tap imitated: Harbour's form was saved with Skyline's address | Fill the addresses again for another project (`key={projectId}` on the form) | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `6b6affc`). Without `key={project.project.id}` on the form the test fails. The only test of this reads the source text of the screen; it does fail when the fix is taken away. |
| M23-21 | Medium | `app/src/lib/data/use-resource.ts:22`, `app/src/lib/data/use-kept-resource.ts:27` | When a refresh fails, the good content is replaced by the error page. This also happens for the quiet refresh after a save: finish a task on a weak connection and the whole list is gone, next to "Task marked as done" | Yes, in Tasks. Read for the other screens that use these two | Keep what is shown and say that it could not be refreshed | Open, Dev B |
| M23-22 | Medium | `app/src/app/chat/[id].tsx:84`, `:137` | An open chat does not show a new message from the customer. The app looks again only while one of our own messages is on its way, and a chat has no pull to refresh, so the person must leave and come back. A message that did come in that way stays unread. The web looks again by itself | Read | Look again on a timer while the chat is on screen, and mark as read again | Open, Dev B |
| M23-23 | Medium | `app/src/app/(tabs)/overview.tsx:75`, `:91` | A tap on a number or a source in Overview opens Leads with the old search, owner and dates still on, so the list does not match the number that was tapped. Reports clears them first | Yes: after a search for "sam", "New leads waiting" asked for new leads **and** "sam" | Clear the other filters first, as in `reports.tsx` | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `5276b02`). With the old `set({ tab })` or `set({ source })` in Overview the test fails, and without `NO_FILTERS` in `onlyFilter` the rule's tests fail. |
| M23-24 | Medium | `app/src/app/(tabs)/leads.tsx:108` | Leads search eats the space after a word when the person pauses: "john ", a short pause, "doe" becomes "johndoe" and finds nothing | Yes | Do not write the trimmed words back into the box | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `25113eb`). With the trimmed words written back into the box, in the rule or in the screen, the tests fail. |
| M23-25 | Medium | `app/src/app/website-form.tsx` | Leaving with site addresses that are not saved asks nothing and loses them. Save is not pinned to the bottom as in the mockup, so it can be below the keyboard (M13 S2: ask first, Save stays visible) | Question: read. Place of Save: seen | `use-leave-guard.ts`, and Save in the `footer` of the screen | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `14b66d5`). Without the leave guard the screen test fails, and with `sitesChanged` always false its test fails. With Save taken out of the footer the screen test fails as well. The only test of this reads the source text of the screen; it does fail when the fix is taken away. |
| M23-26 | Low | `app/src/app/sign-in.tsx:115` | Pressing the keyboard's Go key twice signs in twice. Each one counts for the limit, and can send its own code | Yes: 2 requests | Stop when already busy | Open, Dev B |
| M23-27 | Low | `app/src/app/integration-disconnect.tsx:79`, `app/src/app/number-delete.tsx:57`, `app/src/app/website-key.tsx:45` | The dangerous button comes first and Cancel second. M13 S2, the mockup and the web's Disconnect have Cancel first | Seen | Swap them | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `3b6ce3a`). The two buttons were swapped back in each of the three sheets, one at a time: the test for that sheet fails each time. The test reads the source; nothing was run on a phone. |
| M23-28 | Low | `app/src/app/lead/[id].tsx:316` | When the notes of a lead cannot be loaded, the card stays empty with no message and no Try again. It looks as if there are no notes | Yes | Show the error with a retry | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `83a2b92`). Taken away one at a time: the error branch of the notes card, and its Try again button. notes-card.test.ts fails for both. The test reads the source; nothing was run on a phone. |
| M23-29 | Low | `app/src/app/lead-assign.tsx:26` | Opened by a link, the Assign sheet is empty. `lead-mark` loads the lead itself | Yes | Do the same as `lead-mark` | Open, Dev B |
| M23-30 | Low | `app/src/app/support/new.tsx:144` | Staff who open `/support/new` by a link get the form, and are refused only when they send it | Form: seen. Refusal: read (`ticket.create` is for client users) | `RequireRoute` with `action="ticket.create"` | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `7871098`). `action="ticket.create"` taken off the guard in support/new.tsx: the test in sheet-buttons.test.ts fails. The guard itself (require-route.tsx) still has no test: that is in M23-46. The test reads the source; nothing was run on a phone. |
| M23-31 | Low | `app/src/lib/integrations/setup.ts:91` | With more than 50 forms, "Select all" switches Save off and does not say why | Read | Say that 50 is the most | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `f409f4c`). Taken away one at a time: the notice on the screen, and the rule overLimit. setup.test.ts fails for both. The part about the screen reads the source. |
| M23-32 | Low | `app/src/lib/session/project-context.tsx:164`, `app/src/app/connections.tsx` | Opening a row of another client project puts the Connections tab and filters back to the start. The rows are also headed by the connector's name; the mockup heads them with the client project | Tab: yes. Heading: seen | Keep this list's choices, it is not about one project. Swap the two lines | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `e97a687, 8a146b8`). Taken away one at a time: keeping the tab and filters at a project change, emptying them at sign-out, and the project's name as the heading. A test fails for each; the first two are real tests of the stores, the heading test reads the source. |
| M23-33 | Low | `app/src/app/integrations/[platform].tsx:179` | A broken Meta or Google connection offers only Disconnect. That reconnecting is done on the web is said only for one that was never connected | Seen | Say it for a broken one too, until M16 S2 is there | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `d6894bc`). The rule reconnectOnWeb switched off, limited to `broken`, and the sentence taken off the screen: cards.test.ts fails each time. The rule is really tested, the screen part reads the source. |
| M23-34 | Low | `message-bubble.tsx:76`, `project-chip.tsx:22`, `health-pill.tsx:29`, `chat-title.tsx:47` | Text runs out of its box. At normal size, 390 wide: "Sent from the WhatsApp Business app" leaves the chat bubble. At 200%: a long project name leaves the screen, the health pill leaves its card, and the chat's title covers the row under it | Seen in the browser build | Let them wrap or shrink; a font limit for the header | Open, Dev B |
| M23-35 | Low | `app/src/app/website-form.tsx:58` | The form is loaded with the "start connecting" call, so each look at it, and each save, writes an "integration.connect_started" line in the audit log | Read | After the first time, do not start again to refresh | Open, Dev B |
| M23-36 | **High** | `app/src/lib/session/project-context.tsx:135`, `app/src/app/connections.tsx:74` | **Comes with the fix of M23-17.** The new "ask for the list again" is not stopped by a sign-out or by a later tap. (a) Staff member A taps a new client project on a slow network and signs out. B, a client user, signs in. A's list then arrives: B's app takes over A's list of client projects and jumps by itself to a connector screen with the name of A's new client. (b) Without a sign-out: tap a new project, then another row. Seconds later the app changes project and screen by itself, and Back shows "No client projects yet" | Yes, both, in the whole app. The api still refuses B the data of that project: only names can be seen | Drop the answer when the session or the last tap has changed, as the 404 check beside it does. A test for each | **Closed** 2026-12-28 by Dev A. `57001b5` and `8523d97`: after a sign-out the late list changes nothing for the next person, and after a later tap or after leaving the screen nothing opens by itself (all proofs run again). A test fails without the session check, four without the client rule |
| M23-37 | Medium | `app/src/lib/import/file.ts:34`, `app/src/lib/session/project-context.tsx` (`removeExports`) | Import: when the app is closed or killed during the upload, the picked lead file stays in the phone's cache with up to 10,000 names and numbers. The clean-up at the next start and at sign-out empties the export folder only. A copy that breaks off half way (phone full) stays too. On an iPhone the system makes a copy of its own, which the app never removes | Read, in the app and in the picker's own code. The iPhone copy needs a phone | Empty the picker's folder at the same two moments as the exports. This also cures M23-14 | Open, Dev B |
| M23-38 | Medium | `app/src/app/import-leads.tsx:153` | Import: tap Start with no network. The screen says "Importing 248 rows... You can leave this screen and it keeps going", although Start may never have reached the server. Whoever leaves then has no leads and does not know it | Yes: Start never arrived and the text was shown | Say "We do not know yet if the import started. Stay on this screen" until the first answer | Open, Dev B |
| M23-39 | Medium, before push is switched on | `app/src/app/import-leads.tsx:49` | Import: when the client project changes while the screen is open (a tapped notification, or access taken away), the old file stays on screen. Start then always fails with "Try again". After an import, the result of the old project stands in the new one, and "See the leads" opens the new project's leads | Yes, with an imitated tap. **No lead goes to the wrong project:** the api answers 404 | A `key` with the project's id, as Reports has now | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `a522eeb`). The key with the project's id taken off <Import>: screen.test.ts fails. The test reads the source; nothing was run on a phone. |
| M23-40 | Medium | `app/src/app/import-leads.tsx:173`, `:284` | Import: the check before Start leaves out what a person must check. It does not name the client project the leads go to, the file, or what each column becomes ("Mobile" to Phone). The mockup shows all three. An import cannot be undone | Yes, seen beside the mockup | Add the project under the title, the file name, and the target of each column | Open, Dev B |
| M23-41 | Low | `app/src/app/import-leads.tsx:148` | Import: the answer to Start is lost, the state still reads "waiting", and the first Start arrives after all. A second Start is then refused because the import is finished, and the screen says "We could not start the import. Try again". The same text comes when only the check after a lost answer fails | Yes for the first, with an invented answer. The second is read | After a refusal, read the import's state and show it | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `53ef8f7`). Real tests of startOnce in run.test.ts. Without the reading of the import's state after a refusal, and with a failed check told as a failure again, a test fails each time. |
| M23-42 | Low | `app/src/app/connections.tsx:77` | "We could not open this client project" appears in the success message, with a check. The same fault as M23-06 | Yes, seen on screen | Use a notice | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `7de973c`). 'error' taken off the toast in connections.tsx: open-connection.test.ts fails. The test reads the source; nothing was run on a phone. |
| M23-43 | Low | `app/src/app/import-leads.tsx`, `app/src/lib/import/file.ts:6` | Import, small differences: the limits (5 MB, 10,000 leads) are told only after a refusal; result and skipped rows are plain lines, not the tiles and list of the mockup; OpenDocument files (`.ods`), which the web takes, are not offered; a problem or a failed import is not read out by a screen reader | Seen; the last two are read | As in the mockup | Open, Dev B |
| M23-44 | Medium, before push is switched on | `app/src/components/push/push-bridge.tsx:18`, `:42` | **Comes with the fix of M23-17.** A tapped notification that starts the app opens Overview, not its lead, task, chat list or connectors. The list of client projects is not there yet at that moment, so the new check says no, and the tap is then used up. A ticket still opens, and so does a tap while the app is open | Yes, with an imitated notification: lead and new message open Overview. With the bridge of before the fix the same taps open the lead and the Inbox | Wait until the list has loaded, then open. A test for a tap that comes before the list | **Open**, Dev B. `57001b5` makes the tap wait for the list, which is right, but the tap now races with the start page, which sends everyone to Overview. In the browser build the lead or Inbox opens when the list takes 300 ms or more, and Overview when it takes 150 ms or less. On a phone the limit is not known. Wait also until the start page has gone on. With the waiting taken out of `push-bridge.tsx` every test passes: only the helper is tested |
| M23-45 | Medium | `app/src/components/inbox/composer.tsx:118`, `:161` | Chat: a reply is sent but its answer is lost, so an error shows and the text stays. The person corrects the text and taps Send. The box empties as after a good send, but **the api keeps the first text and drops the correction**, because both carry the same id. The customer gets the wrong text. The same happens when a file is removed after a failed send and a text is sent instead (read) | Yes, in the whole app with the api's own rule imitated; the rule itself is in `whatsapp/send.ts:121` | A new id when the text or the file changed after a failed send, as `lib/support/sender.ts` does for tickets. The web gives a new id when a file is removed, but **not when the text is edited** (read): for its owner | Open, Dev B |
| M23-46 | Medium | see "S4: tests and build" | Important rules can break without any test failing: 14 of the 22 breaks tried. All 14 are in screens, in the session and project code, or in the list of api calls. The same gap hides M23-17. Added after M23-11: `clearForSignOut()` and `clearForProjectChange()` can empty nothing, or be swapped, and all tests pass. A new store is missed when it has a type written after its name, has no `clear`, or lies outside `lib/data` and `lib/clients` | Yes, each with the whole test suite | Move the decision out of the screen into a small function with a test, as was done for tickets and import, and test the calls in `endpoints.ts`. No new package needed. Fill each store, call the two functions, and check that they are empty. First: sign-out, project change, screen guard, mark, disconnect one number | Open, Dev B; the screen guard is Dev A's |
| M23-47 | Medium, before the store release | `app/app.json` | The built app asks for more than it uses. Android: microphone, camera, and drawing over other apps. iPhone: texts for camera, microphone and Face ID, in Expo's own English words. The app only opens the photo library. The stores ask for a reason for each | Yes, from the merged settings and the packages' own files. Not from a finished build | `cameraPermission: false` and `microphonePermission: false` for the image picker, `faceIDPermission: false` for the secure store, `android.blockedPermissions` for the rest. Check that sending a video still works | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `4cf8a99`). Taken away one at a time: camera, microphone, Face ID, and a blocked Android permission. app-config.test.ts fails for each. The merged settings (expo config, introspect) now hold only the photo library text for iPhone, and camera, microphone and drawing over other apps are marked for removal on Android. Not checked in a finished build; sending a video still needs a phone. |
| M23-48 | Low | `app/pnpm-lock.yaml` (`react-native-svg` > `css-select` > `domutils`) | `pnpm audit --prod` shows 2 High and 9 Medium. The spec asks for no High. Both High are in code that reads long web pages; the app draws only its own icons and never uses the part of the package that calls it | Yes for the audit; the use was read | Update when `react-native-svg` does. No harm until then | Open, Dev B |
| M23-49 | Low | `app/src/app/(tabs)/tasks.tsx:74`, `app/src/app/chat/[id].tsx:98`, `:117`, `app/src/app/notifications.tsx:64` | **Comes with the shared fix.** A dropped answer still speaks on the next person's screen. Mark a task done and sign out before the answer: the next person sees an **empty green box with a check mark**. Star a chat: they get "We could not save the star", although it was saved. No name or content is shown | Yes, task and star. Read: sending a failed message again, notification settings | Say nothing when `isStale(error)`, in one shared place for messages. A toast should also never show an empty text | Open, Dev B |
| M23-50 | Medium | `app/src/lib/clients/create.ts:19`, `app/src/app/client-new.tsx:52`, `:69`; also `client-edit.tsx:82`, `contact-delete.tsx:56` | **Dev A's own screens.** A super admin creates a client project and signs out before the answer. The next person, also a client user, gets a message with **the name of the new client project**. Before the shared fix it said "created". Now the app takes the dropped answer for a lost connection, looks for the name **with the next person's session**, and says "the project was not created" although it was. Editing a client project and deleting a contact show a message without text (read) | Yes, create, with a manager and with a client user as the next person | Stop at `isStale(error)`: no second look and no message. No toast after the session changed. A test for each | Open, Dev A to fix, Dev B to close |

**Decided by Vansh, 2026-12-28:** M23-48 stays open.

**Signing out while offline** ends the session on the phone only. Accepted by Vansh on 2026-12-27 and written down in the [security review](../security/mobile-review.md).

## S2: does it do what the spec says?

Done = built as written, by reading and in the browser build. Nothing here was checked against the real api or on a phone.

| Spec | Rule | Result |
|---|---|---|
| M10 S1 | Mark a chat as a lead, status from the chat, a double tap makes one, off when offline | Done |
| M10 S2 | Number filter in every tab, in the search and in paging; the state in words | Done, apart from M23-05 |
| M10 S3 | Inbox and chat look, nothing clipped at 200% | Different: M23-34 |
| M10 S4 | Lead card with a long name, an Arabic name, no name, no owner | Done. 1,000 leads: needs a phone |
| M10 S5 | Overview: panels, chart as one sentence, rows open Leads | Different: M23-23. Numbers equal to the web's: not checked |
| M10 S6, S7, S9 | What a client user sees, owner and tasks, extra fields, quick name edit | Done, apart from M23-28 and M23-29 |
| M10 S8 | Several client projects: nothing of the old one stays | Different: M23-02, M23-16, M23-17, M23-20 |
| M11 S2 | Raise a ticket, limits, text kept after a failure, one request id | Done, apart from the question before discarding (M23-08) |
| M11 S3 | Staff list of every project, change status, no question of project | Done. A real push needs a phone |
| M16 S1 | Cards, order, notes, "Coming soon", three parts in Disconnect, counts before Delete | Done. Order of the buttons: M23-27 |
| M16 S1 | A client user can disconnect a number and has no Delete | Done on screen (Delete is not shown, its link gives "This screen does not exist") |
| M16 S1 | A Connections row, or a push, opens the right client project | Different: M23-17 |
| M16 S2 | Sign in to a platform from the app | Missing on purpose (needs M20 and Alex) |
| M16 S3 | Choose the account, forms and fields | Built, but no button leads to it. M23-19 and M23-31 |
| M16 S3 | Google: warning before a new key at Reconnect; "Setup not finished" with Continue | Missing, belongs with S2 |
| M16 S4 | Script as on the web, share, up to 20 addresses with https, new key asks first | Done, apart from M23-20, M23-25 and M23-35 |
| M16 S5 | WhatsApp is connected on a computer, link without a sign-in | Done. The link itself: needs a phone |
| M18 S1 | Old numbers stay and are dimmed; a late answer never replaces a newer one | Done on screen, **not** for the filter list and the file (M23-02, M23-16) |
| M18 S1 | Bars and rows open Leads, "Show as table", sentence for a screen reader, no Owner for a client user | Done |
| M18 S2 | Same cells, columns, names and formula guard as the web | Done by comparing the code. The files were not compared on a phone |
| M18 S2 | 10,000 leads at most, 20 exports per 15 minutes, progress, Cancel | Done. The api's own limit: M22-04 |
| M18 S2 | No file stays after sharing, cancelling, failing or signing out | Done by reading. Needs a phone |
| M18 S3 | Choose, check, start, progress every two seconds, result with the skipped rows | Done, apart from M23-40 and M23-43 |
| M18 S3 | Size checked before the upload; the api's reasons as text | Done |
| M18 S3 | The picker's copy is deleted after the upload, also when it fails | Done in both cases, **not** when the app is closed during it (M23-37) |
| M18 S3 | Never start the same upload twice; read the state after a lost answer | Done. The words are wrong in two cases: M23-38 and M23-41 |
| M18 S3 | A 5 MB file on a slow connection uploads, or fails with a clear message and no leads | Fails with no leads added, but the message is not clear: M22-15 |
| M18 S3 | After it is done, Leads reloads | Done while the screen is open. Leaving during an import: Leads does not hear about the end |
| M13 S2 | Asks before leaving with unsaved text | Different: M23-08, M23-25 |
| M13 S2 | Not-found screen without permission | Done, apart from M23-18 and M23-30 |

Nothing extra was found that no spec asks for. The ticks in M18 point to api tests that exist; they were not run again for this review.

## S3: is each screen solid?

Every screen was opened in the browser build with data, empty, with an error, with a session that had ended, and signed out; at 390 wide and at 360 with 200% text, with a long, an Arabic and a missing name. Sheets were opened at 360, at 200% and signed out. The offline state and double taps were read in the code, not run, apart from the sign-in. "Good" means: every state is there, nothing is off the screen at normal size, one Spectrum button.

| Screen | Result |
|---|---|
| Reports, with range, sort and filters | Good. M23-02, M23-16, M23-21 |
| Export | M23-16 |
| Import | M23-37 to M23-41, M23-43 |
| Integrations | Good since `6ccf2f1` |
| One connector, Disconnect, Delete a number, WhatsApp on a computer | M23-07, M23-18, M23-27, M23-33 |
| Connections and its filters | M23-17, M23-32 |
| Website form, new key | M23-20, M23-25, M23-27, M23-35 |
| Setup: forms, fields, Google link and key | Read; only the fields step was run. M23-19, M23-31 |
| Sign-in, code, forgot password | M23-26. The code screen was read, not opened |
| Overview | M23-21, M23-23 |
| Leads, filters, mark, assign, note | M23-07, M23-24, M23-29 |
| Lead | M23-28 |
| Inbox, numbers, chat, composer | M23-05, M23-22, M23-34 |
| Tasks, one task | M23-06, M23-07, M23-21 |
| Support, ticket, new ticket, status | M23-07, M23-08, M23-30 |
| Project picker | Good, but it does not know a client project made after sign-in (M23-17) |
| Notifications | Not opened: push is off |

**Compared with the mockup (360 wide):** Reports, Integrations, Connections, WhatsApp, website form, Disconnect, Delete, Export and the staff ticket list. The differences are in M23-25, M23-27 and M23-32. Smaller ones: the health pills are outlined, not filled; Export is two buttons instead of two rows; the website form has no client project under its title; Filters is a chip instead of a button in the header. The other screens were not laid next to their mockup.

**Still needs a phone:** the share sheet and the file being gone afterwards; the large numbers in the tiles at 200% text (cut in the browser, which cannot shrink them as a phone does); screen reader; keyboard over the website form and the composer; the iPhone swipe on a sheet that is saving; scrolling 1,000 leads and 90 days of report.

## Import leads: the questions asked

| Question | Answer |
|---|---|
| Can it start twice? | No. Three quick taps on each button gave one picker, one upload and one Start. On the server a second Start of the same upload adds no lead twice (Dev B's test, run again here). No test covers the guard in the screen itself |
| Project changed during the upload or the import? | No lead goes to the wrong project. The screen is wrong: M23-39 |
| Signed out during the upload? | The upload is not cut off. The api checks the session when all of it has arrived, and refuses it, so nothing is stored. The late refusal does not touch the next person since M23-01 was fixed |
| Is the picked file always deleted? | Yes after success, a failed upload, a file that is too large or cannot be read, and a sign-out (then only when the upload ends). **No** when the app is closed during the upload: M23-37 |
| Does it read the file on both phones? | By reading Expo's own code: yes. Needs a phone |

Run in the browser build with an imitated file picker, at 390 and 360 wide and at 200% text: nothing is cut off.

## The shared fix: a late answer is dropped

`8523d97`: when the session has changed since a request was sent, its answer is dropped, good or bad. Checked in a browser build of the whole app with invented answers, and again with the rule taken out, to see that the checks can fail.

| Question | Answer |
|---|---|
| Sign-in with a code | Works: wrong code, new code after 30 seconds, right code. Leaving with "Use a different account" while the code is checked now stays signed out. Without the rule the app signed in anyway |
| Trusted device | Works: the second sign-in sends the saved device and asks no code |
| Sign-out | Works. The sign-out call still goes out with the old session |
| A really expired session | Works: all 15 screens go to sign-in, and signing in again works |
| Does a screen show an error, or load for ever? | No screen does, on the eight lists tried: the old answer came late, as an error, or before the new one. Some **messages** still speak: M23-49, M23-50 |
| The same person signs in again | Gets only answers of the new session, on Overview, Leads, Inbox, Tasks, Support, Reports, Integrations and Connections |
| The proofs of M23-16 and M23-36 | No longer work |
| Others | Closes the open part of M23-10. Cures M23-03, whose test is missing |

Not checked: a real phone, the real api, a real notification.

## S4: tests and build

At `1d5f5a7`, 2026-12-28. Dev B's part. Every break was made in a copy outside the project; the project itself was not changed.

**The important rules, broken on purpose.** Each break ran against the whole app suite (428 tests).

| Rule | What was broken | Does a test fail? |
|---|---|---|
| Sign-out | the token stays in memory | **No** |
| | the token stays on the phone | **No** |
| | the lists in memory are not emptied | **No** |
| | an ended session does not sign out | Yes |
| Change of project | the lists in memory are not emptied | **No** |
| | a project that is not in the list is chosen | Yes |
| Permissions | a client user sees every Menu row | Yes |
| | the guard of the screens lets everyone in | **No** |
| Marking | every mark is sent as MQL | **No** |
| | "Not qualified" goes without a reason | **No** (the api refuses it) |
| Replying | allowed after 24 hours | Yes |
| | a repeated send gets a new id, so the customer gets it twice | **No** |
| Deleting a number | possible before the counts are shown | **No** |
| | a client user gets the sheet | **No** (the api refuses it) |
| Disconnecting | one number disconnects all of WhatsApp | **No** |
| | the wrong id is sent as the project | **No** |
| Export | a name that is a formula goes into the file | Yes |
| | the file stays after a failure | **No** |
| Import | the picked file is not deleted | Yes |
| | Start runs twice on a double tap | **No** |
| Notifications | a bad id opens a screen | Yes |
| Tickets | a repeated send gets a new id | Yes |

Moving a lead is Dev A's: Dev B breaks that one.

**Are the tests themselves strong?** Yes, where they exist. 241 small automatic breaks in 59 tested files of Dev B: 203 noticed, 38 not. The 38 are mostly edges without harm (exactly 60 seconds, exactly 5 MB, a rounding). One is worth a test: the connector filter of Connections (`lib/integrations/cards.ts:138`). About 20 test files were also read: none only repeats the code or checks a copy of it.

**Logic no test touches:** `use-cursor-list` (M23-05), `use-resource` and `use-kept-resource` (M23-21), `use-paged-list`, `push/device`, `secure-token-store`, `inbox/pick`.

| Check | Result |
|---|---|
| Skipped tests | None |
| Flows for Maestro (10) | Written, never run |
| A test that depends on the speed of the computer | `contracts-hermes.test.ts` failed once on a very busy computer, and passes in one second otherwise. Not a finding |
| Every package is used and in the lockfile | Yes. `expo-linking`, `expo-system-ui` and `react-native-screens` are not named in the code: the router and the dark setting need them |
| Every package is approved | **Question:** the spec of M18 still asks for `expo-file-system`, `expo-sharing` and the picker for lead files, and no answer is written there |
| `pnpm audit --prod` has no High | No: M23-48 |
| Only permissions the app uses | No: M23-47. The iPhone build allows secure connections only |
| Secrets in git, also in older commits | None found. The hits were picture data and the patterns of our own scan. `google-services.json` is there on purpose: **Vansh confirms in the Google console that its key is limited to `ae.sharkx.yancrm`** |
| `git diff` empty after S4 | Yes, apart from this report |

## Who empties what

"Sign-out" includes a session that ends by itself, unless the line says otherwise. "Project" means a change of client project.

| Kept in memory | Sign-out | Project | A late answer |
|---|---|---|---|
| `lead-store` | yes | yes | Written by an open lead screen. After a sign-out dropped since `8523d97` |
| `inbox-store` (unread count) | yes | yes | Dropped |
| `media-cache` (12 pictures) | yes, through `inbox-store` | yes | Dropped when the picture is off screen |
| `task-store` | yes, not its time zone (M23-12) | the same | Dropped after a sign-out since `8523d97` |
| `ticket-store`, `integrations-store`, `signal` | counters and choices only | the first two | Nothing to keep |
| `number-filter` | yes | yes | Dropped |
| `reports-store` | yes | yes | **Written** (M23-02) |
| `contact-store`, `pipeline-store` | yes | yes | For Dev B to check |
| `clients/favicon` | yes | no: one icon per project, on purpose | For Dev B to check |
| `leads-query` (filters, owners) | yes | yes | Follows the list on screen |
| `use-resource`, `use-paged-list`, `use-kept-resource` | go with their screen | by key | Dropped for another key |
| `use-cursor-list` | goes with its screen | by key | **Written** (M23-05) |
| `push-state` | **only a manual sign-out** (M23-09) | not needed | Can be set after sign-out (read) |
| `session/secure-token-store` | the session token goes; the trusted-device token and the push-off flag stay, by design | not needed | See M23-01 and M23-03 |

## Read and found clean

- **Old project's leads for a moment after a switch** (a starting point): not seen. Watched every change and every frame of the Leads tab in the browser build. Not checked on a phone.
- A lead, chat, task or person is opened by ids only. No name, email or phone in a parameter, apart from M23-13.
- No log line, no database and no clipboard use in the app.
- A chat message that failed keeps its text and its request id, and is sent again only when the person asks.
- After a 404 the list of client projects is asked for again, at most every 3 s, and a project that was taken away is left.
- A session that ends while a form has unsaved text goes to sign-in without a question and without the form.

## Not read

The files of Dev A (Dev B reviews them). `push/device.ts` and `push-bridge.tsx` were read but not run: push is off. Nothing was run on a phone.

**Tests for the fixes:** M23-01, 02 and 18 have them, M23-16 for all but its last case; for the others they are still to write. When this was first read, sign-out, an ended session and a change of project, each with a request still open, had no automatic test. The proofs above were throwaway scripts and are not in the project.
