# M23 report: the phone app, its data and its screens

**Reviewed commit:** `cb398cf` on `app-changes` · **Date:** 2026-12-27 · Spec: [M23](../specs/M23-review-app-code-and-screens.md)

| Part | Reviewer | State |
|---|---|---|
| S1, files of Dev B | Dev A (Claude Code) | Done, findings below, nothing fixed yet |
| S1, files of Dev A (`contact-store`, `pipeline-store`, `use-move-lead`, `use-board`, `lib/clients`) | Dev B | Not started |
| S2, S3, S4 | see the spec | Not started |

**How it was tested:** in a browser build of the app with invented answers from a made-up api, not on a phone and not with the real api. "Read" means found by reading the code, not run.

## Findings

Weights are the reviewer's proposal. Vansh confirmed the High ones and their owners on 2026-12-27. The reviewer closes each finding after reading its fix.

| ID | Weight | File and line | What happens, and how | Proved? | Fix | Status |
|---|---|---|---|---|---|---|
| M23-01 | **High** | `app/src/lib/api/client.ts:109` | A late 401 of an old session ends the new one. Two ways: a slow request is still open at sign-out; or the sign-out call itself is answered 401, because that session had already ended on the server. The next person signs in, reaches Overview, and seconds later is back on "Your session ended" | Yes, both ways, in the whole app | Compare the token that was sent with the one in use now | Open, Dev B |
| M23-02 | **High** | `app/src/app/reports.tsx:116` | Campaign names of one client project appear in the Reports filter of another. Open Reports for project A while its answer is slow, go back, switch to B, open Reports: when A's answer arrives it replaces B's list. The same line could put them there after a sign-out (read, not run). Not marked Critical: names of campaigns only, no lead, and it needs an answer slower than the switch | Yes: B's filter listed only A's campaign | Keep the list only when the project is still the open one | Open, Dev B |
| M23-03 | Medium | `app/src/lib/session/session-context.tsx:147` | After "Try again" on the start error, the sign-in form shows while the old session is still being checked (up to 10 s). Whoever signs in then gets the old person's name and role in the Menu, or is signed out if the check is answered 401. The api still checks the real session, so no data opens | Yes, both | Show the start screen while checking, and drop an old check after a sign-in | Open, Dev B |
| M23-04 | Medium | `app/src/lib/api/client.ts:90` | The time limit stops when the first part of an answer arrives. If the rest never comes, the screen loads forever and offers no retry | Yes: still waiting after 3 s with a limit of 0.1 s | Keep the limit until the whole answer is read | Open, Dev B |
| M23-05 | Medium | `app/src/lib/data/use-cursor-list.ts:23` | Inbox: tap Unread while the first answer of All is slow. The late answer changes where Unread goes on, so scrolling down asks for the wrong page and chats can be missing from the list | Yes: Unread asked for its next page with the marker of All | Tie the markers to the list they belong to | Open, Dev B |
| M23-06 | Medium | `app/src/app/(tabs)/tasks.tsx:74` | A task that could not be finished shows its error in the success message, with a check, so it looks saved. The text says "We could not load this" | Yes, seen on screen | Use a notice or an alert | Open, Dev B |
| M23-07 | Medium | `lead-mark`, `lead-assign`, `lead-note`, `task/[id]`, `integration-disconnect`, `number-delete`, `website-key`, `ticket-status`, `support/new`, `whatsapp-connect` (all in `app/src/app`) | Closing a sheet or form while it saves can also close the screen under it, and a failure is then never told | Read here. The same pattern was proved and fixed in Dev A's screens (`cb398cf`) | `lib/nav/use-still-open.ts` | Open, Dev B |
| M23-08 | Medium | `app/src/app/support/new.tsx:58` | The question about unsaved text never appears: this version of the router no longer sends the `beforeRemove` event, so what was typed is lost without a word | Read. Dev A's own guard had the same fault: proved and fixed in `cb398cf` | `lib/nav/use-leave-guard.ts` | Open, Dev B |
| M23-09 | Medium, push is off | `app/src/lib/push/push-state.ts:4` | The push token is emptied at sign-out but not when a session ends by itself. The next person sees push as on, and the old registration stays. See M22 S3 | Read | Empty it in both cases | Open, before push is switched on |
| M23-10 | Low | `app/src/app/task/[id].tsx:34`, `:67`, `app/src/lib/data/use-move-lead.ts:45` | An answer that arrives after sign-out is written into the emptied task or lead store and stays in memory. No screen shows it to the next person | Read | A life counter as in `pipeline-store` | `use-move-lead.ts`: fixed in `e365ac6` with a test, **Dev B to close**. `task/[id].tsx`: open, Dev B |
| M23-11 | Low | `app/src/lib/session/project-context.tsx:62`, `:152` | The list of stores to empty is written twice. A new store is easily forgotten in one | Read | One shared list, and a test that fails for a store that is not on it | Open |
| M23-12 | Low | `app/src/lib/data/task-store.ts:30` | `clear()` keeps the old time zone. Until the next list arrives, a due time could be shown in the old project's zone | Read | Reset it | Open |
| M23-13 | Low | `app/src/app/integrations/[platform].tsx:115`, `:122` | A WhatsApp number's label and last four digits travel as navigation parameters. The rule is: no name or number there | Read | Pass the id and look the rest up | Open |
| M23-14 | Low | `app/src/lib/inbox/pick.ts:35` | A picked document is copied into the app's cache folder, and nothing deletes it after sending or at sign-out. The security review says nothing is written to the phone | Read. Needs a phone | Delete after sending and at sign-out | Open |
| M23-15 | Low | `app/src/components/ui/toast.tsx` | A message on screen at sign-out, or one that arrives just after, stays up to 3 s over the sign-in page. Dev A's client project messages hold a project name | Read | Empty it at sign-out | Open |

**Signing out while offline** ends the session on the phone only. Accepted by Vansh on 2026-12-27 and written down in the [security review](../security/mobile-review.md).

## Who empties what

"Sign-out" includes a session that ends by itself, unless the line says otherwise. "Project" means a change of client project.

| Kept in memory | Sign-out | Project | A late answer |
|---|---|---|---|
| `lead-store` | yes | yes | Written by an open lead screen, and M23-10 |
| `inbox-store` (unread count) | yes | yes | Dropped |
| `media-cache` (12 pictures) | yes, through `inbox-store` | yes | Dropped when the picture is off screen |
| `task-store` | yes, not its time zone (M23-12) | the same | **Written** (M23-10) |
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

The files of Dev A in S1 (Dev B reviews them). `push/device.ts` and `push-bridge.tsx` were read but not run: push is off. Nothing was run on a phone.

**Tests for the fixes:** still to write. Sign-out, an ended session and a change of project, each with a request still open, have no automatic test today. The proofs above were throwaway scripts and are not in the project.
