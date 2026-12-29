# M21 · From demo to production: clean the app and prove it against the live backend

Owner: M (mobile), with Alex for the api and the release · Branch: `app-changes` · Parents: [M13](M13-mobile-menu-and-shared-rules.md), [M20](M20-mobile-verified-links.md), [M4 to M8](M4-M5-M7-M8-mobile-inbox-hardening-push-release.md) · Runbook: [release-runbook](../mobile/release-runbook.md) · Tracker: none

**Requested by Vansh on 2026-12-27.** Status: ready, not started. **Start it when Vansh says the local app development is done.** Until then the demo sign-in stays: development needs it.

**Decided by Vansh on 2026-12-28:** M21 waits until after his own review in the app.

## Goal

The app that goes to the stores has no demo sign-in, no demo screens and no demo addresses. It talks to `https://api.tech.sharkx.ae`, shows real data, works with every connector the web has, and its release does not break the live web.

## Where we stand (checked 2026-12-27)

| Fact | Meaning |
|---|---|
| `https://api.tech.sharkx.ae/health` answers `ok` for database and queue | The live backend is healthy |
| `https://api.tech.sharkx.ae/m/v1/me` answers **404** | The phone routes are **not live yet**. The app cannot work there until S3 is done |
| `eas.json` has `REPLACE-WITH-...` as api address and no web address | A store build made today would reach nothing |
| `/privacy` and `/reset` on `tech.sharkx.ae` answer 200 | The two web pages the app opens exist |
| The api refuses to start with `MOBILE_DEV_LOGIN=true` outside a developer's machine | Good. S1 removes the code as well |
| `pnpm db:seed` accepts `APP_ENV=production`, and `--reset` deletes **every** client project | Dangerous. Closed in S1 |

## Order and stop points

| Step | What | Who | Stop for a yes |
|---|---|---|---|
| S1 | Remove the demo code | Developer or Claude Code | |
| S2 | Production settings | Developer | |
| S3 | Merge and release the backend | Developer, Alex | **Before the merge to `master`, and again before the release to `main`** |
| S4 | Automatic tests | Developer or Claude Code | |
| S5 | Real data on real phones | A person | |
| S6 | Every connector | A person with the platform accounts | **Before connecting anything** |
| S7 | Go or no-go | Vansh | **Yes** |

A step that fails stops the next one.

## S1 · Remove everything demo

Search first, then remove. The table is what exists today; the search finds what was added since.

```
git grep -nIiE "dev.?login|dev.?bypass|devSignIn|__DEV__|states-demo|sheet-demo|statesDemo|sheetDemo|demo|mock|fixture|localhost|10\\.0\\.2\\.2|127\\.0\\.0\\.1|REPLACE-WITH|TODO|FIXME" -- app api/src/modules/mobile api/src/modules/auth
```

**App**

| Where | Remove |
|---|---|
| `src/app/sign-in.tsx` | The two "Continue as" buttons, `dev()`, `devBypass`, `devSignIn` |
| `src/lib/session/session-context.tsx` | `devSignIn`, in the type, the code and the context value |
| `src/lib/api/endpoints.ts` | `devLogin` |
| `src/lib/env.ts`, its test, `.env.example` | `EXPO_PUBLIC_DEV_BYPASS` and `devBypass` |
| `src/app/states-demo.tsx`, `src/app/sheet-demo.tsx` | Both files, their entries in `_layout.tsx` and their buttons in `more.tsx`. The buttons are hidden in a store build, but the **screens are still inside it** and a link can open them |
| `messages/en/auth.json` (`dev`), `messages/en/account.json` (`statesDemo`, `sheetDemo`) | The strings |

**Api**

| Where | Remove or change |
|---|---|
| `modules/auth/dev-login.ts` and its export | Remove |
| `modules/mobile/routes.ts`, `app.ts` | The dev-login route and the `devLogin` option |
| `modules/mobile/dev-login.test.ts` | Remove. Keep the test in `mobile.test.ts` that the route does not exist, and drop the exception for it in the parity test |
| `lib/env.ts`, its test, `.env.example` | `MOBILE_DEV_LOGIN` and its check |
| `db/seed.ts` | Refuse `production`, always. Keep it for local and staging. Tell its owner first |

**Keep:** test files and fixtures (they are never in a build), `localhost` in the `.env.example` files and in the `development` profile, the real empty, loading, error and offline states.

**After this, local sign-in** uses a seeded person with `SEED_PASSWORD` and the real code step. Before removing the demo sign-in, write it down in a short `app/README.md` (new): without an email service, the local api saves every email as a file in `api/.mail/`, and the code is in the newest one.

**So it cannot come back:** add `app/scripts/check-no-demo.mjs` to `pnpm lint`. It fails on the words above in `app/src` and `app/messages`, on a `REPLACE-WITH` in `eas.json`, and on an `http://` address in the `preview` or `production` profile.

**Done when**
- [ ] The search finds nothing outside the "Keep" list, and each thing kept has a reason.
- [x] The new check fails when one demo word is put back, and passes without it.
- [ ] A person signs in locally with email, password and code.
- [ ] `pnpm db:seed` with `APP_ENV=production` refuses, with a test.

## S2 · Production settings

| Setting | Value |
|---|---|
| `EXPO_PUBLIC_API_URL`, profile `production` | `https://api.tech.sharkx.ae` |
| `EXPO_PUBLIC_WEB_URL`, profile `production` | `https://tech.sharkx.ae` |
| Profile `preview` | The staging addresses. Without a staging backend, remove the profile. Do not point it at production by habit |
| `version` in `app.json` | `1.0.0`; build numbers count up by themselves |
| Push | APNs key and FCM account in EAS credentials, never in git |
| Verified links | The files, keys and Team ID of M20, if S2 of M16 is built |

- A local release build also reads `app/.env.local`. Build for the stores with EAS, or move that file away first, or a laptop address ends up in the app.
- There is no secret in the app. Everything named `EXPO_PUBLIC_` can be read by anyone who has it.

**Done when**
- [ ] `npx expo-doctor` is clean and `pnpm bundle` works for iOS and Android.
- [ ] The built files contain `api.tech.sharkx.ae` and none of: `localhost`, `10.0.2.2`, `REPLACE-WITH`, `dev-login`, `states-demo`, `sheet-demo`.

## S3 · Bring the backend live without breaking the web

The live web and the live api are used every day. The phone routes are added beside them.

1. Merge `origin/master` into `app-changes`. If both sides have a migration with the same number, `master` keeps it and the branch makes its own again (this happened on 2026-12-27: 0030 became 0031). Put back hand-written lines such as `GRANT`: the generator does not write them.
2. Read what the merge changes for the web: `git diff origin/master...HEAD -- api web`. Expect new files, new exports and `web/src/contracts`. **Anything that changes an existing web route or shape needs Alex or John.**
3. `node scripts/verify.mjs --to master` passes.
4. **Stop. Ask Vansh.** Then merge to `master`.
5. On staging, if there is one: migration applied, web smoke test, app sign-in. Without staging, say so in the report and do step 6 at a quiet hour, with someone watching.
6. Take a database backup and note its time ([BACKUP-RESTORE](../BACKUP-RESTORE.md)). **Stop. Ask Vansh.** Then the pull request `master` to `main`. The api runs the migration when it deploys; the worker is deployed with it.
7. Straight after: the check below, then sign in on the web and open Overview, Leads and Inbox.

**`scripts/live-smoke.mjs`** (new). It only reads, needs no login and holds no secret:

| Request | Must answer |
|---|---|
| `GET api.tech.sharkx.ae/health` | 200, `status` `ok`, database and queue `ok` |
| `GET api.tech.sharkx.ae/m/v1/me` | **401** (404 means the phone routes are not live) |
| `POST api.tech.sharkx.ae/m/v1/auth/dev-login` | **404** |
| `GET api.tech.sharkx.ae/leads` | Refused: a normal api route stays closed to the internet |
| `GET tech.sharkx.ae/`, `/privacy`, `/reset` | 200 |

**If something breaks:** put the previous api, worker and web deployment back in Railway. The new migration only adds tables and one column, so the older code runs with it. Do not undo a migration by hand.

**Done when**
- [ ] The smoke check passes, and the web works for a client user and for staff.
- [ ] The api's error log shows nothing new for one hour.
- [ ] A push job runs on the worker without an error.

## S4 · Automatic tests

`verify.mjs` picks the checks from what changed. For this step run **everything** once, on the commit that is released:

- [ ] `node scripts/verify.mjs --all --to master`: api, web and app (types, lint, tests, contracts, brand).
- [ ] Each phone route: parity with its web route, and refused without a session, for another client's project and for the wrong role.
- [ ] Web end-to-end tests: `cd web && pnpm build && pnpm test:e2e`.
- [ ] The three Maestro flows in `app/.maestro` on a real build. They have never been run; repair what they find. Add one that opens the Menu and one screen of each group.
- [ ] The app's contracts equal the live api's: build the app from the commit that is live, or a later one that only adds fields.

Write the numbers in the report. A skipped or failing test is named with its reason, never left out.

## S5 · Real data on real phones

**Prepare on production**
- One client project named clearly as a test, with one client user and one manager, made through the web like any other. Never the seed script, and never a real client's project.
- Check that no demo clients are left on production: the seed's client names and the `demo-falcon-` leads. **List them for Vansh; delete nothing without a yes.** For the Falcon rows there is a script that removes only those (`db/seed-falcon-demo.ts --remove`). Never run `db/remove-all-clients.ts` or `db:seed` there.

**Check** with a production build on one iPhone and one Android phone, installed fresh, with the web open beside it:

| Check | Pass |
|---|---|
| Sign in with password and emailed code; wrong code; trusted device; sign out | As on the web |
| Overview, Leads, Inbox, Tasks, and every Menu screen that is built | The same numbers, names, words and times as the web |
| Mark a lead, add a note, assign, finish a task, move a stage | Shows on the web at once, with an audit row naming the right person |
| Client user, manager, super admin | Each sees only their rows; a client user never sees another client |
| A person in two client projects | Switching leaves nothing of the other project on any tab |
| Push for a new lead, a message and a task | Arrives, names nobody, opens the right screen, stops after sign-out |
| Offline, slow network, an api error, an ended session | A clear state with a way on. Never a blank screen |
| Smallest phone, largest text, screen reader | Nothing cut off, everything reachable |
| Update over an older build | Opens without a crash |

## S6 · Every connector, clean, as on the web

**Clean** means: it starts as "Not connected" with nothing left from before, one real lead comes in, and after Disconnect nothing of the connection is left while the leads stay.

**Before you start**
- Use the test client project and **our own** test Page, ad account, number and website. Never a client's.
- Connecting a WhatsApp number touches the real Business app on that phone. Use a number that is only for tests.
- The platforms' "test lead" tools make leads marked as tests. **The CRM hides those from every list, in the web and the app, and sends nobody a notification.** They prove that the webhook arrives, nothing more. For the checks below submit the real form once as a visitor.
- Marking a real lead MQL or SQL sends a real event to Meta or Google. Switch the test project's Conversion feedback off first, or use a test dataset. Test it on purpose in step 7.

**The same nine steps for every connector**

1. The card says "Not connected", in the web and the app.
2. Connect. Until M16 S2 and M20 are built, do it on the web and check the result in the app. After that, connect one from the app as well.
3. Choose the account, the forms and the fields. The card says "Connected" with the same account, in both.
4. Cancel a second sign-in half way. Nothing changes and the first connection still works.
5. Submit one real lead. Within a minute it is in the app and the web once, with the right source, campaign, name, phone and answers. Write down the time it took. The push arrives.
6. Send the same lead again if the platform can. No second lead.
7. Meta and Google only: with Conversion feedback on, mark the lead in the app. The log says Sent, and the platform shows it.
8. Reconnect. Account, forms and fields are kept and a new lead arrives.
9. Disconnect. The card says "Not connected" in both, a new lead is refused, the old leads stay, no saved access is left, and the other client projects still work. Then connect once more, to prove that a clean start works.

**What is special for each**

| Connector | Also check |
|---|---|
| **WhatsApp** | Connected by QR on a computer. A message in both directions, a photo, a document, the chat history progress, a reply after 24 hours is refused. Two numbers in one project, disconnect one. Delete shows the right counts and a client user cannot do it |
| **Meta Lead Ads** | Two forms on one Page. Facebook and Instagram. An admin who loses the Page gets the right message |
| **Google** (Ads and YouTube) | The 10-digit customer ID. **Reconnect makes a new key and the old one stops**: the warning is shown and leads arrive again after the new key is pasted into Google Ads |
| **Website form** | The script on a real page of our own site, an address that is not on the list is refused, a new form key stops the old script |
| **CSV import** | A CSV and an Excel file with created, joined and skipped rows, a file without phone and email, the same file twice |
| **TikTok** | An ad account and a form, `auth_code` on return, an ended sign-in |
| **LinkedIn** | An ad account and a form, the delay between two checks for new leads |
| **Snapchat** | An ad account and a form |

- A connector that a platform has not approved yet, or that says "Coming soon", is written down as **not tested, waiting for {platform}**. It is never marked as passed because its automatic tests are green.
- Check the state of each on the day in `docs/meta-go-live-data.js` and on the Integrations page. Do not trust this spec for it.
- At the end: disconnect everything in the test project, and look at the Connections list and the audit log. Every connect and disconnect has one row.

**Result table** (copy into the report, one row per connector): approved by the platform · steps 1 to 9 · seconds until the lead showed in the app · iPhone · Android · problems.

## S7 · Report, and go or no-go

`docs/mobile/production-review.md`, one page: the released commit, what was removed, the test numbers, the smoke check, the phones used, the connector table, what is not tested and why, open problems with their weight. No names, numbers or keys of real people.

**No-go** if one of these is true:
- a demo sign-in, screen or address is in the build;
- one person can see another client's data;
- the web got worse in any way;
- a lead is lost, doubled or under the wrong source on a connector that is open;
- the smoke check fails.

Then: TestFlight and the Play internal track first, SHARKX uses it for some days, and the staged rollout of the runbook. The store reviewer gets a client user in a project made for the review, with a mailbox for the code. There is no fixed code and no way around the sign-in for them.

## How to run it with Claude Code

> Local development of the app is done. Run `docs/specs/M21-mobile-demo-to-production.md` on `app-changes`: S1, S2, and the checks of S4 that need no phone. Search again before you remove anything, and show me what you keep and why. Stop at every stop point in the spec and ask me. Do not merge to `master`, release, connect a platform or delete anything on production without my yes. Then write the report with what is still open for S5 and S6.

## Questions for Vansh

1. **Is there a staging backend for the app?** Recommended: yes, even a small one. Without it, the first real test of the phone routes is on production.
2. **Which Page, ad accounts, website and WhatsApp number may we use for tests?** S6 cannot start without them.

## Out of scope

New features, Arabic and French (M6), load tests, and changes to the platform consoles.
