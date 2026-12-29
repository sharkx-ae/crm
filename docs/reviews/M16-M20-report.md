# M16 to M20 report: the last screens of the phone app

**Branch:** `app-changes` · **Date:** 2026-12-28 · Specs: [M16](../specs/M16-mobile-integrations.md), [M17](../specs/M17-mobile-project-settings.md), [M19](../specs/M19-mobile-clients-team-audit.md), [M20](../specs/M20-mobile-verified-links.md)

Claude Code built and reviewed everything here. Each part was read by an agent that did not build it. Every High fix, and all of F and H, was checked again by another agent that had neither built nor reviewed it. **Nothing was run on a phone.** What to try there: [device-checks.md](../mobile/device-checks.md).

## Parts

| Part | What | State |
|---|---|---|
| A | M17 S1 Client users, M19 S2 Team | Built, reviewed |
| B | M17 S2 Lead qualification, M17 S4 Client type, business hours, website | Built, reviewed |
| C | M17 S3 Conversion feedback | Built, reviewed |
| D | M17 S5 Pipeline stages, M19 S3 Audit log | Built, reviewed |
| E | M16 S3 Account, forms and fields | Built, reviewed |
| F | M22-01: a phone request is refused before its body is read | Built, reviewed, checked again and closed |
| G | M22-06, 07, 08, 11, 12 and M23-09, 44: push | Built, reviewed. **Push is still switched off** |
| H | M16 S2, M20 S1 to S4: connect a platform from the app | Built, reviewed, checked again and closed. **Switched off** (`MOBILE_PLATFORM_CONNECT`) until M20 S0 passes on real phones |

## Findings of the reviews

Hashes are commits on `app-changes`.

| ID | Weight | What happened | State |
|---|---|---|---|
| R-A1 | Medium | No test saw a wrong permission on routes whose rule depends on the input (client user or manager) | Fixed, `1fef50c` |
| R-A2 | Medium | After a client user was removed, Leads and Tasks went on showing them as owner | Fixed, `ccfe7b1` |
| R-A3 to R-A6 | Low | An old person could be opened again by a link; unclear words for someone gone or already changed; status read out twice | Fixed, `ccfe7b1` |
| R-B1 | Medium | Saving a time zone or website cleared the search and filters of Leads | Fixed, `ec6ab23` |
| R-B2 | Medium | A new time zone saved right after the website did not reach the other screens | Fixed, `c29c1c9` |
| R-B3 | Medium | A double tap in the time sheets went back twice, out of the form | Fixed, `2818f0f` |
| R-B4 to R-B8 | Low | An old failure message came back; the time wheel opened wrong late in the day; a zone the phone does not know blocked Save without a reason; "Kolkata" and "Kyiv" were not found; a test checked a copy of the rule | Fixed, `f63d339`, `3c8c35a`, `7d6ae75`, `e833e07` |
| R-C1 | Medium | After a failed refresh, older rows of a long list could not be reached. Also in Inbox, Leads, Contacts and Support | Fixed, `479c701` |
| R-C2 | Medium | After a new message in an open chat, the older history ended too early | Fixed, `479c701` |
| R-C3 | Medium | A failed refresh was told only at the end of the list | Fixed, `479c701` |
| R-C4 to R-C7 | Low | A late page mixed into new rows; wrong icon on a failed event; a missing second line in Settings; statuses not sent after a project change were not told | Fixed, `479c701`, `b05a0ba`, `e3207a2`, `bf720dd` |
| R-D1 | Medium | A failed change of a stage said "We could not load this" | Fixed, `558617e` |
| R-D2 | Medium | When the chosen target stage was gone, Delete asked the same question again without a reason | Fixed, `558617e` |
| R-D3 to R-D8 | Low | Words for test leads; a double move after a project change; a promise made too early; raw action names; "Yesterday" around a clock change; an empty filter field | Fixed, `558617e`, `83e47d3` |
| R-E1 | **High** | Someone who signed in on the web and stopped before choosing the account could not go on in the app | Fixed, `d0fb743`, `48668be`. Checked again and closed: the first fix sent people to the web when the list could not be read |
| R-E2 | **High** | TikTok, LinkedIn and Snapchat: an account without forms was shown as "no ad account" | Fixed, `d0fb743`. Checked again and closed |
| R-E3 | **High** | When one form was gone, the unsaved fields of the other forms were lost | Fixed, `64f93eb`. Checked again and closed |
| R-E4 to R-E7 | Medium | A lost answer led to a false failure; more than 50 forms could never be saved; a customer ID with spaces was refused; a form without questions could wipe new ones | Fixed, `d0fb743`, `64f93eb` |
| R-E8 to R-E12 | Low | Messages, texts and one frame of the old project | Fixed, `d0fb743`, `64f93eb` |
| R-F1 | Medium | Someone whose access ended during a slow upload could still finish it | Fixed, `cce94e8`, `c01489c`. Checked again and closed |
| R-F2 | Low | An older test, `api/tests/http/meta-disconnect.test.ts`, fails in some run orders. It is the same on `master` and has no link with F | **Open**, Alex: use the test's own form id |
| R-F3 | Low | A phone that is still sending may see "connection lost" instead of the refusal | **Open**, check on a phone |
| R-F4 | Low | A signed-in person without the right still has the whole file read before the refusal | **Open**, Vansh or Alex |
| R-G1 to R-G3 | Medium | A push could be sent twice when a request timed out or broke; a slow Expo held the job up beyond ten minutes | Fixed, `d9b458d` |
| R-G4 | Medium | Closing old rows waited for another worker | Fixed, `d9b458d` |
| R-G5 | Medium | A sign-out in the same moment as the registration gave a server error | Fixed, `86d372b` |
| R-G6 to R-G9 | Low | A phone without a session got pushes; missing tests; a tap was used twice | Fixed, `86d372b`, `7bfedaa` |
| R-X1 | **High** | **No client user could open "New ticket"** in the app since `7871098` (the fix of M23-30) | Fixed, `b30beb1`, `845e13a`. Checked again and closed: every screen is now tested for each role |
| R-H1 | **High** | The last answer of a sign-in was lost on the way: the app said "failed" although the platform may be connected, and did not look again. After a Google Reconnect the old key may already be dead | Fixed, `1490493`. Checked again and closed |
| R-H2 | **High** | Switched off in the middle of a sign-in: only "Try again", which could never work | Fixed, `1490493`. Checked again and closed |
| R-H3 | **High** | The setup said "sign in again", but the connector screen offered no sign-in | Fixed, `1490493`. Checked again and closed |
| R-H4, R-H5 | Medium | A sign-in of more than ten minutes was called "cancelled"; the app's own link that came late was called foreign, also over the sign-in page | Fixed, `1490493` |
| R-H6, R-H7 | Medium | Drawn screens were missing (step 1, failed, done); no Reconnect beside an unfinished setup | Fixed, `1490493` |
| R-H8 | Medium | Some refusals were tested on one platform only, or not at all | Fixed, `b9623dc` |
| R-H9 to R-H12 | Low | A failure after leaving the screen was silent; a link without a state was swallowed; a missing test; a wrong comment | Fixed, `1490493`, `b9623dc` |

**Found by the second checkers and fixed** (each read by another agent afterwards):

| Weight | What happened | Commit |
|---|---|---|
| Medium | Deleting a person while their phone registers was a database deadlock | `1f19ec7` |
| Medium | After a refresh, something deleted or closed to this person stayed on screen: single items, lists, the Pipeline board, stages | `fcb17aa`, `93ad96d` |
| Medium | A session that ended during a save or refresh still showed a message over the sign-in page on some screens | `d9ad97a`, `93ad96d` |
| Low | The sheets for a lead's note and a ticket's status could be opened by a client user through a link; the api refused the change | `845e13a` |
| Low | Site addresses could be removed while they were being saved; setup fields stopped at the first form that failed; an account connected by somebody else meanwhile was not seen | `548ea2d`, `c95efaf` |
| Low | A sign-in link opened while signed out showed a message over the sign-in page | `8a6b51a`, `8514ec2` |
| Low | An old sign-in link of the same person ended the next try with "did not start in this app"; a used link was called "expired" after a project change | `8514ec2`, `d53cff7` |

**How H was attacked:** more than 1,160 forged or foreign sign-ins on all five platforms, none of which reached a platform or stored anything; 2,484 pairs of web requests, `master` against this branch, with the same answers; 4,000 random orders of taps, links, sign-outs and project changes in the app; 65 codes and states searched in logs and database, none found. The one difference for the web: a signed state with an unknown mark is refused. Neither version ever makes one.

**Known and left as it is, all Low:** at 200% text the button "Continue to ..." is cut (the shared button keeps one line, on every screen);  a sign-in that shares no ad account looks like "never signed in"; if Expo answers 500 or 502 after it took a push, it is sent again; a phone that signs out during a long send may still get that push; with many forms and no connection, saving the fields takes long; a tapped notification is lost if the app is closed before its screen opens; an open chat keeps the messages already loaded when access ends, until it is opened again.

## The one migration

`0032_push_device_session`: one optional column `device_tokens.session_id`, its link to `sessions` and an index. Nothing is dropped, renamed or changed. Adding the link blocks writes to `sessions` for a moment when it runs.

## Found in today's web, not changed

1. **Every pipeline stage shows "0 leads" in the web's settings**, and by reading the code a stage with leads cannot be deleted there. Cause: the count in `loadStages`, `api/src/modules/pipeline/service.ts`, compares the wrong column. The app works around it and stays right after a fix.
2. The web's audit log shows client projects in `Asia/Kolkata`, `Europe/Kyiv` and `UTC` in Dubai time.
3. The web's conversion log says "The platform refused it (in_flight)" for an event that is being sent.
4. The web's setup has the faults of R-E3, R-E6, R-E7 and R-E9.

## Is the web unharmed?

Compared with `origin/master` (`3713a3b`). Outside the generated contracts (new types for the phone, and a time zone check that gives the same answer on Node), `web/` differs only in what H needs:

| File in `web/` | What changed | Why today's web is safe |
|---|---|---|
| `app/api/oauth/[platform]/callback/route.ts` | A state marked as "phone" is sent on to a fixed page | A state without the mark takes the same path as before; its tests pass unchanged |
| `app/api/oauth/[platform]/app/route.ts` | New page: "open the app" | New address, asks the api nothing |
| `app/.well-known/*` | Two new public files | 404 until their settings are filled in |
| `lib/env.ts`, `.env.example` | Two optional settings | A wrong value gives a 404 for that file, and the web still starts |
| `messages/*/common.json` | Words for the new page | Only added |

**`master`'s own api tests, unchanged, against the new code: 2913 passed, 6 failed.** All six are lists that must name every route, limit or job, and the phone's are new:

| Test | Why it fails |
|---|---|
| `negative.test.ts`, "answers 404 without the internal token" | It asks every route. A phone route has no internal token |
| `negative.test.ts`, "a pending (code step) session" | It sends the session the web's way. A phone route reads another header, so it answers 401 without a stage |
| `r1-route-isolation.test.ts`, "every registered route was requested" | The phone routes are not on its list. They have their own list in `mobile.test.ts` |
| `inbox-boundaries.test.ts`, "exactly the inbox routes" | The five phone copies are new |
| `queue.test.ts`, "creates every queue" | The job `push.dispatch` is new |
| `rate-limit/index.test.ts`, "the plan's rules" | The limit `mobileAddress` is new |

The branch's versions of these tests check the web routes as before, and the phone routes beside them.

**Existing api files that changed on the branch, and why each is safe.** The packages of this report changed only the ones marked *here*; the rest came with M2 to M22.

| File | What changed | Web |
|---|---|---|
| `lib/http/route.ts`, `lib/http/plugin.ts` *(route.ts: here)* | A second kind of route for the phone; the early refusal is a hook on phone routes only | Same order and answers: 110 web routes asked in about 5,200 ways, old against new, and pinned in `m22-01-web-order.test.ts` |
| `app.ts`, `worker/registry.ts`, `lib/queue/policy.ts`, `lib/rate-limit/index.ts`, `lib/env.ts`, `.env.example` | The phone routes, the push job, a limit and a setting are added | Nothing existing changed. The dev sign-in is off, and the api does not start with it on staging or production |
| `modules/leads/export.ts` | **On purpose:** the export of more than 1,000 leads works again (M22-13), and each page checks the 10,000 limit (M22-04) | Exports that failed now work; others answer as before |
| `modules/whatsapp/inbox/star.ts` | **On purpose:** a client user can take a star off. Before, nothing happened | Only the person's own star in that project |
| `modules/integrations/hub/routes.ts`, `connect/config.ts` *(config.ts: here)* | The same five lines moved into a function; an optional mark for the phone | Same answer |
| `integrations/connect/state.ts`, `meta/service.ts`, `google/service.ts`, `tiktok/service.ts`, `_shared/account-forms.ts` *(here)* | The signed state can carry "phone" | A web state is the same byte for byte; a state without the mark means web |
| `modules/reports/routes.ts` and the `index.ts` files of auth, conversion, csv, google, hub, website, leads, pipeline, projects, reports, tasks, whatsapp *(google and hub: here)* | Only more exports | None |
| `modules/notifications/schema.ts`, `db/schema/index.ts`, migrations 0031 and 0032 *(0032: here)* | One new column and an index on `notifications`, two new tables, one column in a new table | Additions only. M22-14 stays with Alex: the worker must start after the migration |
| `contracts/*` *(audit.ts: here)* | New shapes; the time zone check also works on phones | Same answer on Node |


## Full check

| Check | Result |
|---|---|
| `node scripts/verify.mjs --all --to master` | Green. Tests passed: api @@N1@@, web @@N2@@, app @@N3@@ |
| `pnpm bundle` (app) | Built for iPhone and Android |
| `npx expo-doctor` | 18 of 20 checks passed. The other two ask Expo's servers, which this machine could not reach: **run it once on a computer** |
| `pnpm build` (web) | Built |
| `pnpm test:e2e` (web) | 60 passed, 9 failed, 20 skipped, 2 did not run. **The same nine fail on `master`** |

**The browser tests.** None of the failures comes from this branch. They were run with the browser of this machine and without IPv6; nothing in the repository was changed for that.

- Seven of the nine: `tour.spec.ts`, "replay starts again from the account menu", opens the welcome tour for the shared admin and leaves it open, so it covers the page in later tests. Run without it, all seven pass.
- The other two use the real api, and the same tour covers the page. With the tour marked as seen they pass, and two later tests then run and fail, on `master` too: `client.spec.ts` does not know that client users have Tasks (R16), and `f15b-smoke.spec.ts` expects stage columns on the pipeline of a new, empty client project.
- **To do on `master`, by the owner of the web tests:** repair these tests. They were not changed here, because this work may not edit `web/`.

## Questions for Vansh

1. **Push and the 12 hours.** A session ends after 12 hours without use, and a phone without a session gets no push. So nobody gets a push in the morning after a quiet night. Accept, or give push a longer limit?
2. Fix the "0 leads" count? It changes the live web.
3. Should disabling a manager ask first? Today it acts at once, on the web and in the app.
4. Opening the website form writes an audit row each time, on the web too. Keep it?
5. The app offers every time zone the api accepts, the web only Dubai and Casablanca. Good?
6. Second lines in Settings ("3 people", "6 stages") as in the mockup need extra data. Wanted?
7. The first setup now ends with the "Done" screen of the mockup. Keep it?
8. The sign-in says "SharkX only reads the leads", as the web does; the mockup says "YAN CRM". Change both?

## Before push is switched on

- The question about the 12 hours.
- Push is off only because the app never registers a phone; the api has no switch of its own.
- One push token of a foreign Expo project may make Expo refuse a whole group of 100. Not tested.
- If "enhanced security" is switched on at Expo, the job needs an access token.
