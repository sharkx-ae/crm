# M13, M14, M15 and M19 S1 report: Menu, Pipeline, Contacts, Client projects

**Branch:** `app-changes` · **Date:** 2026-12-29 · Specs: [M13](../specs/M13-mobile-menu-and-shared-rules.md), [M14](../specs/M14-mobile-pipeline.md), [M15](../specs/M15-mobile-contacts.md), [M19](../specs/M19-mobile-clients-team-audit.md) S1

Vansh asked for this review on 2026-12-29. Three Claude Code agents that had not built these screens read every line against the spec, the web and the mockup, and fixed what they found. The High fixes were then checked by other agents. **Nothing was run on a phone.** What to try there: [device-checks.md](../mobile/device-checks.md).

The review also covers the phone routes of these parts (`admin-routes`, `pipeline-routes`, `contacts-routes`), which M22 had left open. They match the web's: same service, permission, input and audit.

## Findings

Commit `1de3a1a` uses the ids R-P10 to R-P12 for other faults: those are in the table of the second checkers below.

| ID | Weight | What happened | State |
|---|---|---|---|
| R-M1 | **High** | Client projects: a tap on a project made after sign-in, or while the list was loading, opened Overview of **another** client project | Fixed, `eac1896`. Checked again and closed |
| R-K1 | **High** | Contacts: a double tap on Delete sent it twice; "no longer available" replaced "Contact deleted." and two screens closed | Fixed, `6d3291f`, `d3a839f`. Checked again and closed |
| R-P1 | **High** | Pipeline: two quick moves of one lead went out together and could end in the wrong stage | Fixed, `50928dc`. Checked again and closed |
| R-P2 | **High** | Pipeline: a move that worked but lost its answer was called "not moved" | Fixed, `50928dc`. Checked again and closed |
| R-M2, R-M3 | Medium | A new project was called "no longer exists"; after Create or Save the old list could stay | Fixed, `eac1896` |
| R-M4 | Medium | A lost answer at Create: an old project could be reported as the new one, or the own new one as "name already in use" | Fixed, `eac1896` |
| R-M5 | Medium | Double taps on Create, Save, New key, Disconnect and Delete sent two requests | Fixed, `eac1896`, `c212c31` |
| R-M6, R-M7 | Medium | Reading the project list again closed open forms and lost typed text; data of the last project stayed in memory after it was taken away | Fixed, `80ca59b` |
| R-M9 | Medium | After a WhatsApp number was deleted, its chats and people stayed in other lists | Fixed, `c212c31` |
| R-M15 | Medium | A double tap wrote a lead note twice; closing the sheet lost the text without a question | Fixed, `51a875b` |
| R-P3, R-P4, R-P5, R-P8 | Medium | An old error stayed on the board; a message stood under the wrong lead; double taps closed two screens; the board did not fill up after moves | Fixed, `50928dc`, `ff5b6ce` |
| R-P10 | Medium | A lead is moved in the same moment as a stage is deleted: one of the two gets a server error, **on the web too** | **Open**, John. In `writeStageMove` of `api/src/modules/pipeline/service.ts`, lock the target stage (`FOR KEY SHARE`) before the lead |
| R-K2, R-K3, R-K6 | Medium | After a delete with a lost answer the person stayed on screen; their card stayed in Pipeline; a new note was missing on the profile | Fixed, `6d3291f` |
| R-K4 | Medium | Long lists: a late page could leave people out or bring a deleted one back. Also in Leads and Support | Fixed, `134b128` |
| R-K5, R-K7 | Medium | After a project change the old person stood under the new project's name, and the old search was used again | Fixed, `6d3291f`, `003a610` |
| R-M8, R-M10 to R-M14, R-M16 to R-M19 | Low | Dead buttons after a 404; two screens closed by a double tap; empty picker; project name missing under some titles; two words and one icon; 1000 without a comma; more double taps | Fixed, `eac1896`, `c212c31`, `8a8176c`, `347a79a`, `0f259b4`, `51a875b`, `efc08cd` |
| R-P6, R-P7, R-P9 | Low | A stage that loaded for ever; one frame of the old project; 1000 without a comma | Fixed, `50928dc`, `63a9137` |
| R-K18 | Low | After a rename or a new time zone, the old one could stay on screen | Fixed, `8ffc44c` |
| R-P13 | Low | A lead moved again after a project change and back could end in the wrong stage | Fixed, `2cf4f51` |
| R-K8 to R-K17 | Low | "Show 0 contacts" while loading; long searches; a company listed twice; empty delete sheet; Arabic names in English sentences; small buttons; others | Fixed, `003a610`, `134b128`, `6d3291f` |

**Found by the second checkers and fixed** (each read by another agent afterwards):

| Weight | What happened | Commit |
|---|---|---|
| Medium | Support: a ticket typed for one client project could be sent for another, when access to the first ended meanwhile | `239a4e5` |
| Medium | An older answer of the project list could replace a newer one: a project just opened vanished, or a wrong one appeared | `3b08d5a` |
| Medium | Create with a lost answer: a project that a colleague had made with the same name was reported as the new one | `4b306ba` |
| Medium | Pipeline without a connection: the message sent people to look at an old board | `1de3a1a` |
| Low | A waiting move was sent after the session had ended; an older answer put an old status back on a lead; the last person of a list was never asked for after a delete elsewhere | `1de3a1a`, `b5df446` |

**How it was attacked:** 40,000 random rounds of moves in the Pipeline, 10,000 of the project list and 10,000 of the long lists, with late, lost and refused answers, project changes, sign-outs and a second person. After the fixes: nothing of another project or person on screen, nobody twice, nothing sent after a sign-out.

**Known and left as it is, all Low:** a note whose answer was lost can be saved twice (it needs a request id in the api); someone who moves to the top of Contacts while you scroll shows after a refresh; after a project change and back during a move, the board may show the old stage until a refresh.

## Questions for Vansh

1. R-P10 changes code that the live web uses. Shall John fix it?
2. The mockup shows a small number on the Connections row of the Menu; the spec does not. Wanted?
3. Someone without any client project must restart the app after getting one. Add a "Check again" button?
4. A project deleted on the web closes in the app without a word, and the next one opens. Show a message?
5. Someone types in a form and taps a notification of another client project: the text is gone without a question. Ask first? This matters once push is switched on.

## Full check

`node scripts/verify.mjs --all --to master` is green. Tests passed: api 3256, web 1586, app 1335. `pnpm bundle` builds for iPhone and Android.

This review changed the app and two api test files. No file in `web/` and no working code in `api/` changed, so the browser tests of the web were not run again; their last result is in the [M16 to M20 report](M16-M20-report.md).
