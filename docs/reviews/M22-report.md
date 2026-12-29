# M22 report: phone api, security and data

**Reviewed commit:** S1 `cb398cf`, S2 to S4 `7449d4a`, on `app-changes` · **Date:** 2026-12-27 · Spec: [M22](../specs/M22-review-api-and-security.md)

| Part | Reviewer | State |
|---|---|---|
| S1 The guard | Dev A (Claude Code) | Read, findings below. **Alex still has to read it** |
| S2 Phone routes, files of Dev B | Dev A (Claude Code) | Done, findings below |
| S2 Phone routes, files of Dev A (`contacts-routes`, `pipeline-routes`, `admin-routes`) | Claude Code agents that did not build them | Done on 2026-12-29: [report](M13-M15-M19-report.md) |
| S3 Push | Dev A (Claude Code) | Done, findings below |
| S4 The live web | Dev A (Claude Code) | Read, findings below. Dev B reads Dev A's lines, then Alex and John. **The full gate and the web tests are still to run** |

The phone routes and push are not live: they are not on `master` or `main`. **M22-13 is live**, on the web. Tests ran on the local test database only.

**Alex:** read S1 on (date): ____

## Findings

| ID | Weight | File and line | What happens, and how | Proved? | Fix | Status |
|---|---|---|---|---|---|---|
| M22-01 | **High** | `api/src/lib/http/route.ts:203`, `api/src/modules/mobile/routes.ts:474` | The api reads the whole body of a phone request before it checks the session or the address limit. The route for sending a file takes 16 MB, so many such requests from anyone on the internet could fill the memory of the api that also serves the web. **The import upload route (`POST /m/v1/projects/:projectId/csv-imports`, 5 MB, `api/src/modules/mobile/csv-import-routes.ts`) has the same problem**: its body is read up to 5 MB before the session is checked (added by Dev B, 2026-12-28). The web's twin refuses first, on the internal token | Yes: with nobody signed in, 17 MB is refused for its **size** (422), so it was read up to the limit; the web twin answers 404. Filling the memory was not tried | Check the address limit and the session before the body is read | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `731299f, cce94e8, c01489c`). Real sockets: a GET, a small POST in one or two packets, a chunked one and 10 fetches at once cost one session lookup each; only a body that really comes late (80 ms) costs a second. The address is charged once. Second look removed: 6 tests fail; always on: 2 fail. Web requests: same code path and place as on master (read), no new hook. |
| M22-02 | Low | `api/src/modules/auth/service.ts`, `login` | A sign-in that is refused for too many tries still writes an audit row each time. On the phone route anyone can send these without end | Yes: 40 tries from one address gave 35 refusals and 40 rows | One row per address and window, or a limit before it | Open, Alex |
| M22-03 | Low | `api/src/modules/mobile/mobile.test.ts:274` | The test called "every response is no-store" asks one route only, and `negative.test.ts` now leaves the phone out | Yes. The behaviour is right: every phone route, asked without a session, answered `no-store` | Ask every phone route in the test | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `ab4e138`). With `no-store` left off for one route (`/m/v1/notification-prefs`) in `plugin.ts`, the new test that asks every phone route with and without a session fails and names that route. |
| M22-13 | **High** | `api/src/modules/leads/export.ts:26` as it is on `main` | **On production now, on the web.** Exporting leads fails for every client project with more than 1,000 leads in the chosen filter. The api gives them in pages of 1,000, and a page that has a next one is refused by the api's own check. An audit row says the export was made; the person gets an error | Yes, with the code of `main` on the test database: a page with a next one fails the check, the last page passes. The same test passes on this branch. Not tried on production | Already written: `73e7995` on this branch, read here and found right. It is one file and can be released without the phone work | Fixed on `app-changes` only, with a test in `leads/export.test.ts` that fails without it. **Still broken on production** until it is released: Vansh decides when. John's module |
| M22-04 | Medium | `api/src/modules/mobile/leads-export-routes.ts:27` | The limit of 20 exports in 15 minutes counts only a request without a page marker. On the phone route the caller chooses the marker, so a signed-in person can export without a limit. The 10,000 row check is skipped in the same way. They get only leads they may already see, and every page writes an audit row. The web makes the marker itself | Yes: 25 of 25 went through with a made-up marker; without one the limit refused | Count the later pages too, with a higher limit of their own | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `6a153f2`). Both parts were taken away, one at a time: without the later-page limit the bucket test fails (200 instead of 429), and with the row check on the first page only the cap test fails (200 instead of 422). |
| M22-05 | Low | `api/src/modules/mobile/mobile.test.ts:1189` | The test that should notice a route without an isolation case only checks that the route was asked once, by anyone. A new route asked only by its own client user passes | Read. Every route of Dev B was asked by hand here and is clean, see S2 | Ask each route as a client user of another project, from one table | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `3103968`). With one route taken out of the table the coverage test fails and asks for it. With the project check of `route.ts` opened for foreign projects, the new test fails too and names two routes; the other routes are still refused by their service, a second lock behind the first. |
| M22-06 | Medium | `api/src/modules/push/dispatch.ts:104` | The same push can be sent twice. A row is closed only after Expo answers and nothing holds it before that, so two workers at once (during a deploy), or a crash in between, send it again | Yes: two runs at once sent one push twice | Claim the rows before sending | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `d9b458d`). Each part of the rule was taken away one at a time (skip locked, pushed_at set before sending, no second try when one phone may have the push) and a test failed each time; two workers and a crash cannot send twice, a crash can only lose a push. |
| M22-07 | Medium | `api/src/modules/push/dispatch.ts:122` | Pushes can be lost without a trace. When Expo refuses one (too many, wrong credentials, a 400 or 401), the row is closed and nothing is logged. With wrong credentials every push is lost and nobody knows | Yes, with five kinds of refusal: closed, not sent, no row in `error_log` | Report the code, without the token, and try "too many" again | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `d9b458d`). Without the report, or with the refusal's own text let through, tests fail; error_log gets a code word and a count, and the bound values of a failed query are cut off before anything is stored. |
| M22-08 | Medium | `api/src/modules/push/dispatch.ts:75` | A phone is chosen by person only. It goes on getting pushes after its session has ended, and after signing out offline, with no end. A person who was disabled or removed from a project still gets those of the last ten minutes. The text is general ("New lead"), without a name or a project | Yes, each case. See also M23-09 | Tie the phone to its session or remove it when the session ends; check that the person is active and in the project | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `2b719ec, dfef50e, 86d372b, 1f19ec7`). Without the lock on the person the test fails. 180 rounds against the real database (4 registrations against delete, disable and sign-out, random timing): no deadlock, only success or 401, no phone left behind. |
| M22-09 | Medium | `api/src/modules/push/dispatch.ts:50`, `:138` | The job loads the database also while push is off: two transactions per client project, every minute | Yes: 200 projects, no phone, nothing new: 401 transactions and 3.1 s each minute | Stop at once when no phone is registered, and ask only the projects that have open rows | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `ba68466`). Without the early stop the test 'touches no client project' fails; with a second transaction per project the transaction count test fails. While push is off the job now does one small read. Only part of the suggested cure is not there: once a phone is registered the job still opens one transaction for every client project each minute, not only for those with open rows. |
| M22-10 | Low | `api/src/modules/push/dispatch.ts:138` | The first run after the release closes every old bell row in one go per project. If that takes over 30 s the database stops it, and it fails again every minute | Measured: 100,000 rows in one project took 9.4 s on this computer. How many production has is not known | Close them in batches | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `ba68466`). Without the batch limit the test fails (0 rows left open where 5 are expected). At most 5,000 rows are closed in one statement, and at most 10 batches per project in one run. |
| M22-11 | Low | `api/src/modules/push/expo.ts:33` | The call to Expo has no time limit of its own. An answer that arrives broken counts as "not sent", so the same push can go out again each minute, for ten minutes | Read | A time limit, and do not repeat after a 200 | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `d9b458d`). Time limit, 504, a line that falls away, a 200 without a ticket and stopping the run: taken away one at a time, a test fails each time. Expo itself was never contacted. |
| M22-12 | Low | `api/src/modules/push/devices.ts:10` | A person can register any number of phones. One bell row then makes as many messages | Read | A limit per person | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `86d372b`). Without the deletion of the oldest phone, or without the lock per person, the limit tests fail, one of them with registrations really at the same moment. |
| M22-14 | Low | `api/railway.worker.json` | The new worker code writes the column `pushed_at`. The migration runs before the api starts, but nothing makes the worker wait for it. A worker that starts first cannot write bell rows, and the work around them fails until it is tried again | Read | At the release: deploy the api first, then the worker. Write it in the release steps (M21 S3) | Open, Alex |
| M22-15 | Medium | `api/src/lib/http/plugin.ts:75`, `app/src/lib/api/endpoints.ts:325` | Import from the phone: the api cuts off every request that takes longer than 30 to 60 seconds, but the app allows 120 for the file. A 4 MB file on a slow network always fails, and the person reads "Check your connection". No lead is added | Yes, with the real api on this computer: 4 MB in 56 s arrives, slower than that is cut off at 60 s (408). Not tried behind Railway | A longer limit for this one route, or a message that says the file is too large for this connection. The limit is in Alex's part | **Closed** 2026-12-28 by a checker who did not write the fix (Claude Code, `482f7de`). Solved with the message, not with a longer limit. Without the check in `import/run.ts` the 'too slow' test fails, and without its text in `problems.ts` the wording test fails. Not tried behind Railway. |

**When (Vansh, 2026-12-28):** M22-09 and M22-10 are fixed before the merge to `master`, because the job runs even while push is off. The other push findings (M22-06, 07, 08, 11, 12, and M23-09) are fixed before push is switched on. The High ones, M22-01 and M22-13, come before the merge in any case.

**Decided by Vansh, 2026-12-28:** M22-02 and M22-14 stay with Alex. M22-01 is fixed on this branch without any change to how a web route answers.

## Questions for Alex

1. **Which address does the api see behind Railway?** The 600 a minute, and the 25 failed sign-ins per 15 minutes, count per address. If the api sees an address of Railway's own network, all phones share one limit. Check it on staging with two phones on different networks before the release.
2. **Are the two limits right for phone networks?** Many people can share one address there. After 25 failed sign-ins from it, nobody on that address can sign in for up to 15 minutes. The web has the same rule.

## The checks of the spec

| Check | Result |
|---|---|
| No phone route without a session, apart from the sign-in steps, and those are limited | Yes. Tested on every phone route (`negative.test.ts`) |
| A half-signed-in session opens nothing else | Yes, tested. It can read its own name and email (`/me`), as on the web |
| A phone cannot set its own address, use the web's token header or reach a web route | Yes, tested. Behind Railway: question 1 |
| The demo sign-in exists only on a developer's machine | Yes. The api does not start with it unless `APP_ENV=local` and it is not a production process, and then the route is not registered |
| No token, email, code or body in a log or error text | Yes, by reading: route pattern, status, time and user id only. Not tried with a proxy |

**Starting points**
- *The limiter lets everyone through when it fails.* Cleared for sign-in: that rule covers signed-in routes and the code step. The password step has its own limits, which refuse when they fail, and a code dies after 5 wrong tries whatever the limiter does.
- *`no-store`:* cleared, see M22-03.
- *600 a minute:* still open, see the questions.

## S2: the phone routes of Dev B

Every route in `routes.ts`, `integrations-routes.ts`, `reports-routes.ts` and `leads-export-routes.ts` was read beside its web twin and then really asked, on the test database. Action, audit, schemas, service and limits are the same as the web's. Read by: Dev A, 2026-12-27.

| Route (after `/m/v1`) | Client user of another project | Ids of another project | Note |
|---|---|---|---|
| `GET /leads` | 404 | own list only |  |
| `GET /leads/:id` | 404 | 404 |  |
| `GET /leads/:id/notes` | 404 | 404 | A client user: 403 |
| `POST /leads/:id/notes` | 404 | 404 | A client user: 403 |
| `POST /leads/:id/status` | 404 | 404 |  |
| `POST /leads/:id/assign` | 404 | 404 |  |
| `PATCH /leads/:id` | 404 | 404 | A client user: 403. Takes the name only, on purpose |
| `POST /leads/export` | 404 | own list only | M22-04 |
| `GET /reports/overview` | 404 | own list only |  |
| `GET /reports/breakdown` | 404 | own list only |  |
| `GET /projects/:projectId/tasks` | 404 | own list only |  |
| `POST /projects/:projectId/tasks/:id/done` | 404 | 404 |  |
| `GET /tickets` | 404 | own list only |  |
| `GET /tickets/:id` | 404 | 404 |  |
| `POST /tickets` | 404 | no other id | Staff: 403 |
| `POST /tickets/:id/status` | 404 | 404 | A client user: 403 |
| `GET …/inbox/summary` | 404 | own list only |  |
| `GET …/inbox/chats` | 404 | own list only |  |
| `GET …/inbox/chats/:conversationId/messages` | 404 | 404 |  |
| `POST …/inbox/chats/:conversationId/read` | 404 | 404 |  |
| `POST …/inbox/chats/:conversationId/star` | 404 | 404 | See below |
| `GET …/whatsapp/messages/:messageId/media` | 404 | 404 |  |
| `POST …/conversations/:conversationId/lead` | 404 | 404 |  |
| `POST …/conversations/:conversationId/messages` | 404 | 404 |  |
| `POST …/conversations/:conversationId/media` | 404 | 404 | M22-01 |
| `POST …/messages/:messageId/retry` | 404 | 404 |  |
| `POST …/csv-imports` | 404 | no other id | M22-01, M22-15 |
| `POST …/csv-imports/:uploadId/start` | 404 | 404 |  |
| `GET …/csv-imports/:uploadId` | 404 | 404 |  |
| `GET …/integrations` | 404 | own list only |  |
| `POST …/integrations/:platform/connect` | 404 | no other id | See below |
| `POST …/integrations/:platform/disconnect` | 404 | 404 |  |
| `PUT …/forms/origins` | 404 | no other id |  |
| `POST …/forms/rotate` | 404 | no other id |  |
| `GET …/whatsapp/numbers` | 404 | own list only |  |
| `GET …/whatsapp/numbers/:numberId/delete-counts` | 404 | 404 | A client user: 403 |
| `DELETE …/whatsapp/numbers/:numberId` | 404 | 404 | A client user: 403 |
| `GET /connections` | 403 | no id | Staff only, as on the web |
| `GET /projects/options` | own projects only | no id | Read, not asked here |
| `POST /devices`, `POST /devices/remove`, `GET` and `PUT /notification-prefs` | own only | no id | No web twin. Read; Dev B's tests cover another person |

The sign-in routes are in S1. "Ids of another project" was tried by a manager and by a client user.

- **Id in the address and another in the body:** refused with 422 on all five routes that take both.
- **Audit:** no refused request wrote an audit row or changed the tables watched here (leads, notes, messages, numbers, tickets, tasks, stars). Tests stop when a change does not write the declared number of rows.
- **What a client user gets:** each answer is the same as the web's, apart from the time of day in the inbox summary. It holds owners' names, which is meant since R16.
- **Logic in `modules/mobile`:** none, apart from the refusals named here.
- **Star:** the removal as the system is limited to the project, the chat and the person's own id, after a check with the person's own rights. Clean. Alex still has to agree.
- **Connect:** refused before anything is stored, and a new platform is refused by default. Clean.

**Import routes (M18 S3), read on 2026-12-28 at `723160d`.** Action, audit, schemas, service and the limit of 20 an hour equal the web's, and the limit is shared with it. Dev B's tests cover the super admin, a manager, a client user of the project and one of another project; they were run again here (64 passed, with `mobile.test.ts`). An upload of one project asked through another gives 404. A refused file stores nothing and writes no audit row. The answer never holds the rows, only the first one as a sample, as on the web. The larger body limit holds for the upload route only.

**Question:** `a14d486` adds three exports to `integrations/csv/index.ts` and registers the routes in `app.ts`. Do John and Alex know?

## S3: push

| Check | Result |
|---|---|
| No name, number or message in a push | Yes: a fixed title, the kind and two ids |
| A person registers, reads and removes only their own phone | Yes. A phone that changes hands moves to the new person |
| One client project at a time, nothing from a project they cannot open | One at a time: yes. The rest: M22-08 |
| No harm with push off | No error and no call to Expo. Load: M22-09 and M22-10 |
| Migration `0031` | Only adds two tables, one empty column and two indexes. The `GRANT` is there, for the system role only. Making the index holds up new bell rows for a moment |

## S4: what touches the live web

Every changed line in `api/` outside `modules/mobile` and `modules/push`, in `web/` and in `scripts/` was read.

| Files | Effect on the web |
|---|---|
| `lib/http/route.ts`, `plugin.ts` | None. A web route takes the same path as before: internal token, `x-session-token`, same order. The new branch needs `channel: 'mobile'` |
| `lib/rate-limit`, `lib/env.ts`, `.env.example`, `app.ts` | None. One new rule for the phone. One new variable, optional and off. **No new variable is required** |
| `index.ts` of auth, conversion, hub, website, leads, pipeline, projects, reports, tasks, whatsapp; `reports/routes.ts` | None. Exports only |
| `integrations/connect/config.ts`, `hub/routes.ts` | None. The same five lines moved into a function |
| `contracts/projects.ts` | None in Node or a current browser. An old browser without the list of time zones no longer crashes |
| `contracts/index.ts`, `jobs.ts`, `push.ts`, `web/src/contracts` | None. Additions only |
| `notifications/schema.ts`, `db/schema/index.ts` | M22-14 |
| `queue/policy.ts`, `worker/registry.ts`, `jobs/push-dispatch.ts` | One more job a minute: M22-09, M22-10 |
| `whatsapp/inbox/star.ts` | **Changes the web, for the better:** a client user can now remove a star. Before, it came back |
| `leads/export.ts` | **Changes the web, for the better:** M22-13 |
| `scripts/sync-contracts.mjs` | None. It also writes the copy for the app |
| Changed tests | Phone routes are taken out of web-only checks, and have checks of their own apart from M22-03. Nothing else is weaker |

- **Old web with the new api, and the reverse:** fine. No answer the web reads has changed its shape.
- `master` has nothing that is missing here.

## Not read

`contacts-routes`, `pipeline-routes` and `admin-routes` (Dev A's own). Dev A's own lines in S4 (the exports of `f35eda0` and one line in `app.ts`) still need Dev B. Nothing was sent to Expo, and no phone was used. The full gate (`verify.mjs --all --to master`) and the web end-to-end tests have not been run on this commit. In S1 only `login`, `verifyCode`, `resendCode` and `logout` of `auth/service.ts` were read, not password reset or invites: the phone has no route for those.
