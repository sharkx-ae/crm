# M22 · Code review: phone api, security and data

Owner: the developer who did **not** write the part under review (see "Who reviews what") · Branch: `app-changes` · Partner spec: [M23](M23-review-app-code-and-screens.md) · Earlier reviews: [mobile-review](../security/mobile-review.md), [R1](R1-security-audit.md) · Tracker: none (do not invent an id)

**Requested by Vansh on 2026-12-27.** Status: draft, not started.

## Goal

Someone other than the author has read every line of the phone's api, and every serious problem is fixed with a test before anything goes to `master` (M21 S3).

## Why

- `scripts/verify.mjs` proves that the tests pass. It does not prove that the tests are right, or that a case was not forgotten.
- Every `/m/v1` route is open to the internet. It has no internal token in front of it, unlike the web's routes.
- The only security review of the phone api was written by its own author and says so. Alex's review is still open there.

## Rules for the reviewer

1. **Never review your own code.** Use a new Claude Code session that did not write the part.
2. **Read first, change nothing.** Fixes come after the findings are agreed.
3. Read the code itself, not the commit message, the spec's ticks or the test names.
4. A finding needs a file and line, what a person would have to do, and what goes wrong. If you cannot say that, write it as a question.
5. Prove a Critical or High finding with a failing test before you fix it. A finding you could not prove is marked "not proved".
6. Say what you read and found clean. Say what you did not read.
7. Local data only. Never production, never a real client's account.
8. No style remarks: Biome covers those. No new features and no large refactors.

## Who reviews what

The code to read is `git diff origin/master...app-changes`. Snapshots, lockfiles and generated copies (`web/src/contracts`, `app/src/contracts`) are not read; `sync-contracts` checks them.

| Part | What | Written by | Reviewer |
|---|---|---|---|
| S1 | The guard: `lib/http`, `lib/rate-limit`, sign-in, `dev-login` | Dev B | Dev A, then **Alex** |
| S2 | Phone routes: `mobile/routes.ts`, `integrations-routes.ts`, `reports-routes.ts` | Dev B | Dev A |
| S2 | Phone routes: `contacts-routes.ts`, `pipeline-routes.ts`, and those of M17 and M19 when they land | Dev A | Dev B |
| S3 | Push: `modules/push`, the worker job, migration `0031` | Dev B | Dev A |
| S4 | Everything that touches the live web | Both | The one who did not write the line, then its owner |

Check the author with `git log` before you start. Order: S1, S4, S2, S3.

**Starting points** below come from a first reading on 2026-12-27. They are leads, not findings: prove or clear each one, and do not stop at them.

## S1 · The guard

Read `api/src/lib/http/{route,plugin,mobile-limit}.ts`, `lib/rate-limit/index.ts`, `modules/auth/dev-login.ts`, `lib/env.ts` and the sign-in routes in `mobile/routes.ts`.

**Check**
- No route under `/m/v1` can be reached without a session, apart from the sign-in steps, and those are limited.
- A half-signed-in session (before the emailed code) opens nothing else.
- A phone cannot set its own address, use the web's token header, or reach a web route.
- The demo sign-in cannot exist outside a developer's machine.
- Tokens, emails, codes and bodies are in no log and no error text.

**Starting points**
- `mobileAddress` allows 600 requests a minute per address. Mobile networks put many people behind one address. Could one office or one phone network lock out others? The number was never confirmed by Alex.
- The limiter lets everyone through when it fails. Is that still right for the sign-in steps?
- `api/tests/http/negative.test.ts`: the "is never cached" test now leaves out the phone routes. Is `no-store` proved for them anywhere else?

**Done when**
- [ ] Every check above has a yes or a finding.
- [ ] Alex has read S1 and written his name and the date in the report.

## S2 · The phone routes

**Check for every route**
- `action`, `audit` and schemas equal the web twin, and the `can()` project id comes from the same place the service uses.
- When an id is in the address and in the body, a mismatch is refused.
- Four people were really tested: super admin, manager, a client user of the project, a client user of another project. Another project gets 404, never 403 and never data.
- Two ids of different projects in one request (project A with a lead of project B) get 404.
- A client user's answer holds only client-safe fields. Compare the real answer, not the type.
- Every change writes exactly one audit row, and none when it fails.
- No logic in `modules/mobile`: it calls a service and returns the answer.

**Starting points**
- Newer routes are tested in files of their own. The isolation test for the web skips every phone route and trusts `mobile.test.ts` to notice a missing one. Does that check really see the routes of the new files?
- `modules/whatsapp/inbox/star.ts` removes a star as the system, past row-level security. Confirm the filters (project, chat, own user id) and that Alex agrees.
- The connect route refuses Meta, Google, TikTok, LinkedIn and Snapchat by a list in `integrations-routes.ts`. Confirm that nothing is stored before the refusal, and that a new platform is refused by default.

**Done when**
- [ ] The report has one line per route: read by, result.
- [ ] A test fails when a new phone route has no isolation case.

## S3 · Push

Push is switched off in the app (`PUSH_ENABLED = false`), but its tables, routes and worker job go live with the api.

**Check**
- A push never holds a name, a number or a message.
- A person can register, read and remove only their own phone.
- The job reads one client project at a time and cannot send a person something from a project they cannot open.
- The job does no harm with push switched off: no error, no calls to Expo, and no heavy load with 200 projects.
- Migration `0031` only adds things, is safe while the live web is used, and its `GRANT` is there.

**Starting points**
- `dispatchPush` picks phones by user id only. Does a phone still get pushes when its user is **disabled**, when the session has **expired**, or when they were **removed from the project** after the bell row was made?
- Rows are marked as sent after Expo answers. Can two runs overlap, or a crash in between, send the same push twice?
- Of the statuses Expo can answer with, which one leads to a push that is lost without a trace?

**Done when**
- [ ] Each question has an answer with a test, or a finding.

## S4 · What changes for the live web

These files are used by the web today. A mistake here breaks paying users.

Read the whole diff of `api/` outside `modules/mobile` and `modules/push`, plus `web/` and `scripts/`. At least: `app.ts`, `contracts/projects.ts`, `contracts/jobs.ts`, `lib/env.ts`, `lib/queue/policy.ts`, `worker/registry.ts`, `notifications/schema.ts`, `integrations/connect/config.ts`, `integrations/hub/routes.ts`, `whatsapp/inbox/star.ts` and every module `index.ts`.

**Check**
- No web route changed its address, action, answer or limits.
- The api still starts with today's production settings: no new required variable.
- Old web with the new api works, and new web with the old api works, because they do not deploy in the same second.
- No existing test was made weaker. Read every change in `api/tests` as if it hid a bug.
- Each export or edit in another developer's module is known to its owner.

**Done when**
- [ ] Every changed line in these files is explained in the report as "no effect on the web" or as a finding.
- [ ] `node scripts/verify.mjs --all --to master` and the web end-to-end tests pass on the reviewed commit.

## Findings and fixes

**Report:** `docs/reviews/M22-report.md`. Start with the commit that was reviewed and who reviewed it.

| ID | Weight | File and line | What happens, and how | Proved? | Fix | Status |
|---|---|---|---|---|---|---|

| Weight | Means | When it is fixed |
|---|---|---|
| **Critical** | Someone sees or changes another client's data, gets in without signing in, or data is lost | Stop. Tell Vansh the same hour. Nothing is pushed on top until it is fixed |
| **High** | A person can be harmed or a main function breaks in normal use | Before the merge to `master` |
| **Medium** | Wrong in a rare case, or a protection that is missing behind another one | Before the store release |
| **Low** | Small, with no harm to people | Listed. Vansh decides |

1. The reviewer writes the findings and pushes only the report.
2. Vansh and the author go through Critical and High. The author may disagree, with a reason in the report.
3. The **author** fixes, one commit per finding: `M22-03: <what>`. Each fix has a test that failed before it.
4. The **reviewer** reads the fix and closes the finding. An author never closes their own.
5. A finding in Alex's or John's module goes to them first.

Never write in the report how to use a hole that is still open on production. Tell Alex and Vansh directly.

## From now on: a short review for each new section

M17, M19, M16 S2 and S3, M18 S2 and S3, and M20 are reviewed as they are built, not at the end.

1. The author pushes a finished section and says which commits.
2. The other developer reviews only those commits, within one working day, against S2 here and S2 to S4 of M23.
3. Findings go into the same two reports. The author does not start a third section while a High finding of theirs is open.

M16 S2 and M20 need Alex as well.

## Done when

- [ ] S1 to S4 are complete, and every "Written by" has a different "Reviewer" in the report.
- [ ] No Critical or High finding is open.
- [ ] `docs/security/mobile-review.md` is updated: what is confirmed, by whom.
- [ ] M21 S3 (merge to `master`) does not start before this.

## Out of scope

The web's own older code (F15e to F15g cover it), load tests, a paid penetration test, and the app itself (M23).
