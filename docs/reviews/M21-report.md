# M21 report: Client users in the Menu, and M21 S1, S2 and S4

2026-12-29 · branch `app-changes` · spec [M21](../specs/M21-mobile-demo-to-production.md). Built by Sonnet agents, reviewed and fixed by an Opus agent that built none of it.

**Not done, on purpose:** S3, S5, S6, S7. No merge to `master`, no pull request, no release, no platform connected, nothing sent to production.

## Client users is a Menu row (commit `229f424`)

Menu, Setup, after Integrations, for staff (`clientuser.manage`, per client project). It left the Settings list, which now has five project rows. The screen and its route are unchanged. A client user sees no row and is refused by link. Tests, `client-users.yaml`, the mockup and M13, M17, M24 are updated.

## S1: what was removed

| Where | Removed |
|---|---|
| App sign-in and session | The two "Continue as" buttons, `dev()`, `devSignIn`, `devLogin`, `devBypass`, `EXPO_PUBLIC_DEV_BYPASS` |
| App screens | `states-demo.tsx`, `sheet-demo.tsx`, their routes and Menu buttons |
| App strings | `auth.dev`, `account.statesDemo`, `account.sheetDemo`. Found beyond the spec: the unused "Preview as client/staff" and "Foundation preview" strings, the states demo's screen strings, "Sign-in is not available in this build yet" |
| Api | `modules/auth/dev-login.ts` and its export, the `/m/v1/auth/dev-login` route, the `devLogin` option, `dev-login.test.ts`, `MOBILE_DEV_LOGIN` with its check, tests and example line |

`modules/auth` and `lib/env` belong to the other developer (Alex): those edits are in their own commit, `e9e6e0e`. **Alex still has to be told.**

A `MOBILE_DEV_LOGIN` or `EXPO_PUBLIC_DEV_BYPASS` left in someone's environment is now ignored.

## S1: what is kept, and why

| Kept | Reason |
|---|---|
| `__DEV__` in `lib/env.ts` and `lib/privacy/use-app-shield.ts` | Plain `http` and screenshots are allowed only in development |
| "fixture" in `contracts/common.ts` and `messages/en/integrations.json` | A real release state of a connector, as on the web |
| `localhost`, `10.0.2.2` in `app/.env.example`, `app/README.md` and the `development` profile of `eas.json` | Local development; the spec keeps them |
| "demo" in `app/README.md` and `.maestro/README.md` | Sentences saying there is no demo sign-in |
| "mockup" in code comments | The design the screens follow |
| Test files, `lib/testing/`, `lib/reports/fixture.ts` | Never in a build; the new check fails if app code imports them |
| The check's own rules, script and lint line | They name the words they look for |
| The loading, empty, error and offline states | Real states |
| One test that the dev-login route does not exist | The spec asks to keep it |
| `db/seed.ts` and `seed/`, `seed-falcon-demo.ts`, `api/sql/falcon-demo-*.sql`, `remove-all-clients.ts`, the demo-data heading in `api/.env.example` | Database tools, never in the app. `seed.ts` belongs to the other developer |

**So it cannot come back:** `app/scripts/check-no-demo.mjs` runs in `pnpm lint`. It passes on the clean tree and fails on a demo word put back, on `REPLACE-WITH` in `eas.json`, on `http://` in a store profile and on an import of test code. It checks `http://` only in the `preview` and `production` profiles.

## S2: production settings

- `app.json` is `1.0.0`. The production addresses and `autoIncrement` were already set.
- **The `preview` profile is removed:** the repository has no real staging address. A beta build now uses `production`, so it talks to the live backend. S3 has to come first.
- `pnpm bundle` works for iOS and Android with the production values.
- Both bundles contain `api.tech.sharkx.ae` and none of `10.0.2.2`, `127.0.0.1`, `REPLACE-WITH`, `dev-login`, `states-demo`, `sheet-demo`.
- **`localhost` is still in the bundles**, from libraries only (React Native and Expo development helpers, a URL parser, an expo-router message). The spec's "none of: localhost" cannot be met as written.
- **`expo-doctor`: 18 of 20 passed.** The other two need `exp.host`, `api.expo.dev` or `cdp.expo.dev`, which this cloud container blocks. Run `npx expo-doctor` on a normal computer.
- Skipped, they need accounts or keys: push (APNs, FCM) and verified links (Team ID, key files).

## S4: test numbers

`node scripts/verify.mjs --all --to master` passed (types, lint, tests, contracts, brand).

| Project | Before M21: files / passed / skipped | After review: files / passed / skipped |
|---|---|---|
| api | 193 / 3263 / 12 | 192 / 3255 / 12 |
| web | not run before | 114 / 1586 / 5 |
| app | 162 / 1691 / 1 | 162 / 1714 / 1 |

No test failed. The api numbers are lower because the dev-login tests left with the code.

Unit skips are conditions already in the tests: api 12 are LinkedIn-only or Snapchat-only cases; web 5 are 3 language-switch cases (one language is on) and 2 platform cases; app 1 is a light-theme-only case.

**Web end-to-end:** 57 passed, 8 failed, 25 skipped, 1 did not run. `origin/master` (`3713a3b`) gave the same numbers and the same 8 failures, and nothing in `web/` changed. Causes were not investigated. The reviewer did not run it again.

- Failed: `client.spec.ts:20`, `stubbed/trusted-device.spec.ts:13`, `stubbed/workspace.spec.ts` at 31, 52, 90, 98, 172 and 203 (30 s timeouts).
- Skipped: Arabic tests (language is off), 5 in `f15b-smoke` (need `E2E_DATABASE_URL`), 4 in `website-form` (need `E2E_FORM_KEY`), 1 in `client.spec` (depends on the failing manager test).

**Phone routes:** parity is tested generically (4 push routes are phone-only, with no web twin), "no session" by `tests/http/negative.test.ts`, another client project by the M22-05 table. The one gap, a staff member raising a ticket (wrong role), now has a test.

**Maestro:** `menu-groups.yaml` added (one screen of each Menu group). **No Maestro flow has been run.** It uses `back`, which is likely to need a change for iPhone.

**Contracts:** the web and app copies match the api. Comparing with the live api is not possible before S3.

One rate-limit test (429) failed once in a partial run while building, and passed on the rerun and in the full runs.

## Signing in on a phone against a local api

The full steps are in [app/README.md](../../app/README.md). The api side was run for real (password, code from `api/.mail`, `/m/v1/me`, over the machine's network address; dev-login answers 404). **It was not tried on a phone or in Expo Go.**

Expo Go opens one SDK version and this app uses SDK 58. Expo has announced that the stores move to SDK 59 in early January 2027. This comes from search summaries of [expo.dev](https://expo.dev/changelog/sdk-59-beta), and the ways around it in the README were not tried.

## Proposed change to `db/seed.ts` (not applied; tell its owner first)

Today `pnpm db:seed` accepts `APP_ENV=production`, and `--reset` there deletes every client project.

```diff
--- a/api/src/db/seed.ts
+++ b/api/src/db/seed.ts
-  if (o.appEnv !== 'local' && o.appEnv !== 'staging' && o.appEnv !== 'production') {
-    throw new SeedRefused(
-      `db:seed runs only when APP_ENV is local, staging, or production (got ${o.appEnv})`,
-    );
+  // M21 S1: never production. Demo clients do not belong there, and --reset deletes every client.
+  if (o.appEnv !== 'local' && o.appEnv !== 'staging') {
+    throw new SeedRefused(`db:seed runs only when APP_ENV is local or staging (got ${o.appEnv})`);
   }
--- a/api/src/db/seed.test.ts
+++ b/api/src/db/seed.test.ts
-  it('refuses an unknown environment and allows production', async () => {
-    await expect(seed({ appEnv: 'qa', password: PASSWORD })).rejects.toBeInstanceOf(SeedRefused);
-    const r = await seed({ appEnv: 'production', password: PASSWORD, reset: true, now: NOW });
+  it('refuses an unknown environment and production, even with --reset', async () => {
+    for (const appEnv of ['qa', 'production'])
+      await expect(seed({ appEnv, password: PASSWORD, reset: true })).rejects.toBeInstanceOf(
+        SeedRefused,
+      );
+    const r = await seed({ appEnv: 'staging', password: PASSWORD, reset: true, now: NOW });
     expect(r.clients).toBe(5);
```

Tried and then reverted: lint clean, 9 of 9 seed tests pass. The guard reads only `APP_ENV`: `APP_ENV=local` with a production `DATABASE_URL` would still run.

## What the review found and fixed

| Weight | Finding | Fix |
|---|---|---|
| Medium | A session test that the removal dropped was the only one for "the old session is read after the new sign-in" | Restored with the real password sign-in |
| Medium | `app/README.md` left out Expo Go's SDK limit | Added |
| Low | Two unused strings left | Removed |
| Low | The check flagged "demographic" | Allowed, with a test |
| Low | Runbook and store notes told people to give the store reviewer a seeded project | Now a project made for the review |
| Nit | Formatting in two files of the Menu change | Formatted |

## Still open

- [ ] `db:seed` must refuse production (the change above).
- [ ] Tell Alex about `modules/auth` and `lib/env`.
- [ ] Sign in on a real phone against a local api (S1's third box).
- [ ] `expo-doctor` on a normal computer.
- [ ] A staging backend for the app? (M21 question 1.)
- [ ] The 8 web end-to-end failures, also on `master`.
- [ ] **S3:** the phone routes are not live. Merge and release, with your yes at both stop points.
- [ ] **S4:** Maestro flows on a real build.
- [ ] **S5:** real data on one iPhone and one Android phone.
- [ ] **S6:** every connector; needs our own test Page, ad accounts, website and WhatsApp number (M21 question 2).
- [ ] **S7:** go or no-go.
