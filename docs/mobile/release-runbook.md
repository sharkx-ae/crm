# Release runbook: YAN CRM mobile (M8.3)

The submission, review and rollout are done by a person with the store accounts; this is the checklist they follow.

## Before every build
1. `git switch app-changes` (or the release branch the team agrees); `cd app && pnpm verify && pnpm bundle && npx expo-doctor`.
2. Root `node scripts/verify.mjs` (api, web, app all green).
3. `eas.json`: the `production` profile holds `https://api.tech.sharkx.ae` and `https://tech.sharkx.ae`. `pnpm lint` (`check-no-demo`) refuses a placeholder or an `http://` address there. There is no `preview` profile: the app has no staging backend (M21 S2). When there is one, add the profile again with its real `https` addresses, never production's. Build for the stores with EAS: a release build made on your own machine also reads `app/.env.local`, so move that file away first.
4. Version: `app.json` `version` for the people-facing number; `eas.json` `autoIncrement` for the build number.
5. Alex has reviewed any change to `lib/http`, `auth` or `/m/v1` since the last release.

## Build and ship
- Beta: `eas build --profile production --platform all`, then upload to TestFlight and the Play internal track. It talks to the **live** backend, so the phone routes must be live first (M21 S3) and testers use a test client project. SHARKX installs, signs in with a client user, marks a lead, reads a chat (the Maestro flows in `app/.maestro`).
- Android APK to install directly (testing only): `eas build --profile apk --platform android`. Same live addresses as `production`.
- After every backend release: `node scripts/live-smoke.mjs` (reads only, no login).
- Store: the build that passed the beta, `eas submit`. Fill the privacy answers from `docs/mobile/store-release.md`. Answer the reviewer questions with the review account.
- Rollout: iOS phased release (7 days); Play staged rollout 10 % → 50 % → 100 % with a day between steps. Watch the api's error log and `/m/v1` 4xx and 5xx rates before each step.

## Rollback
A bad build is stopped in the store console (halt the Play rollout; pause the iOS phased release or remove from sale) and the previous build stays installed for everyone who has not updated. The api never breaks `/m/v1`: a change that would break an old build gets a `/m/v2` and `/m/v1` keeps working until the old builds are gone. If the api is at fault, roll back the api deploy (Railway) first; the app needs nothing.

## Push keys (M4)
APNs key and the FCM service account live in EAS credentials (`eas credentials`), never in git. Rotate: create the new key in the Apple or Google console, upload it with `eas credentials`, ship nothing to the app, then revoke the old key after a day. A leaked key: revoke at once; notifications pause until the new key is uploaded; sign-in and everything else is unaffected.

## Reviewer account
One client user on a client project made for the review (through the web, never with the seed script), active at all times, with the mailbox described in the store document. After each approval, rotate its password and the mailbox's.

## Contacts and open decisions
Support address, Apple and Google account owners, the reviewer mailbox owner: to be filled in by SHARKX.
