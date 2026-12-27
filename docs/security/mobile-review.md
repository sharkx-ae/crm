# Mobile app security review (M7.1)

Scope: the phone app in `app/` and the `/m/v1` route group in `api/src/modules/mobile`. Written 2026-12-15 from the code on branch `app-changes`.
Status: **a review of the code by its author. It needs Alex's review (he owns `lib/http` and `auth`) and one pass on a real phone.** Nothing here replaces the F15e audit of the web portal.

## What the phone keeps
| Data | Where | Notes |
|---|---|---|
| Session token | Keychain (iOS) / Keystore (Android) through `expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY` | Not backed up, not moved to another device. Android `allowBackup` is off. |
| Trusted-device token | same, second entry | Only replaces the emailed code, never the password. |
| Leads, chats, tasks, notes, numbers | memory only | Emptied at sign-out. No SQLite, no files, no cache. |
| Logs | none | No `console` call in app code (a lint check enforces it); no crash-reporting SDK is installed, so nothing is sent anywhere by accident. |

## What the token can do
It is the web's opaque session token (256 bit, only its hash stored), sent as `Authorization: Bearer` to `/m/v1/*` and nowhere else. The rules are the web's: 12 h idle, 7 d absolute, rotation at the code step, revoked by sign-out, password change and disabling the user. A mobile route runs the same service and the same `can()` check as its web twin (a parity test fails if a declaration drifts) and a client user asking for another client project gets `404`, never data (tested for every route, including the inbox, tasks and overview).

## Transport
- Release builds refuse an `http://` api address and refuse to start with the development bypass set (`src/lib/env.ts`, tested). iOS App Transport Security and Android's default for current target versions already block cleartext.
- No certificate pinning (see findings).
- The token is never in a URL: ids and filters only.

## The public surface the app adds
`/m/v1` needs no internal token, so it is reachable from the internet. Controls: the sign-in rate limits are the web's (per account, per account and address, per address; one generic `401` for every failure; hashing cost), `channel: 'mobile'` is the only way to declare such a route and its url must start with `/m/v1/`, a mobile route ignores `x-client-ip` and `x-session-token` (the address the limits see is the socket's), responses are `no-store`, bodies are capped at 256 KiB, and the development sign-in does not exist unless `MOBILE_DEV_LOGIN=true`, which the api refuses to start with outside `APP_ENV=local` or under `NODE_ENV=production`.

## Findings
| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | No overall per-address cap on authenticated `/m/v1` routes; only sign-in is limited | Low | **Fixed in code 2026-12-21** (`lib/http/mobile-limit.ts`, rule `mobileAddress`: 600 a minute per socket address, counted before the token is looked up, so bad tokens count; fails open and reports a code). Tested with a full bucket, another address, and a forged `x-client-ip`. It touches `lib/http` and `lib/rate-limit`: **Alex to confirm the number and the extra write per request**. The web has the same property behind the BFF |
| 2 | No certificate pinning | Low | Accepted for v1: public CAs and HSTS; pinning breaks on certificate rotation and needs an app update path |
| 3 | No root / jailbreak detection | Info | Out of scope. A rooted phone can read the app's memory; the token is the same one a stolen browser session would give, and revocation is the same |
| 4 | Android hides the recents thumbnail with the secure-window flag, which also blocks screenshots (release builds only) | Info | Accepted; owner to confirm |
| 5 | A lost phone | Medium | Disable the user on the web (revokes every session) or have them reset the password. Staff phones see every client project: sign-in on a staff phone should use a device lock |
| 6 | There is no minimum-version check, so an old build cannot be forced to update | Low | `/m/v1` stays backward compatible; add `/m/v2` for a breaking change; a version gate is an Extra |
| 7 | The `yancrm://` link scheme is registered; the only handler is the push tap (M4), which opens a screen behind the session check | Info | Verified: no handler acts without a session |
| 8 | The development bypass exists in development builds | Info | Cannot reach a release build: the env check throws, the api refuses its flag, the route is not registered |

## Self-check for Alex's review (2026-12-21)
Read again before handing over: `lib/http/route.ts` (a mobile route is never `public`, must live under `/m/v1/`, takes the session only from `Authorization: Bearer`, never reads `x-client-ip` or `x-session-token`), `lib/http/plugin.ts` (internal token skipped for mobile routes only; `no-store` on every non-public response), `dev-login` (registered only when `MOBILE_DEV_LOGIN` is on; the env check refuses it outside `APP_ENV=local` or under `NODE_ENV=production`), and no `console` or request body in the mobile module. Nothing new found beyond the table. This is the author reading their own work: it does not replace Alex.

## Recommended decisions (2026-12-26, for the owner and Alex to confirm)
- #4 (Android screenshots blocked in release builds): keep it. The app shows every client's leads and chats, and the recents thumbnail would otherwise show them.
- #6 (no version gate): accept for v1, as written. `/m/v1` stays backward compatible and a breaking change goes to `/m/v2`.
- #1 (600 requests a minute per address): keep. A busy list screen makes a handful of calls a second, so 600 stops a flood and not a person; one NAT address shared by an office would still fit.

## Decisions
- **2026-12-27, Vansh: signing out while offline is accepted.** Signing out without a connection ends the session on the phone only: the token leaves the phone's memory and its Keychain or Keystore. The api is not told, so on the server the session stays valid until it expires (12 h without use, 7 days at most). Someone would need a copy of the token to use it. To end it at once, disable the user or reset the password on the web (finding 5).

## To do before the beta
Alex reviews `lib/http/route.ts`, `plugin.ts`, `modules/auth/index.ts`, `dev-login.ts`; one pass with a proxy on a real phone to confirm no token or body in any log or URL; decide #4 and #6, and confirm the number in #1.

## Added 2026-12-23: star and stored files on the phone

- `POST /m/v1/projects/:projectId/inbox/chats/:conversationId/star` and `GET /m/v1/projects/:projectId/whatsapp/messages/:messageId/media` are the twins of the web routes (same `chat.read` action, schemas and services; the parity test covers them). Deleting a chat or a number stays on the web.
- Both go through `defineRoute` with `channel: 'mobile'`, so the per-address cap and the per-user inbox limit apply. A client user of another client project gets 404 on both (tested).
- The file comes back as base64 in JSON, held in memory by the app (at most 12 pictures, emptied at sign-out); nothing is written to the phone's storage. No file name or byte count is logged.
- Found while testing: a **client user cannot remove a star**. `app_secure_tenant_table(..., 'write', ...)` creates a staff-only DELETE policy, so the unstar returns `{ starred: false }` and deletes no row. This is on the web too (R9). **Fixed in code 2026-12-26** without a migration: `modules/whatsapp/inbox/star.ts` now removes the caller's own star as the system, scoped to the one project and filtered on the caller's user id, after the visibility check has run under the caller's own role. It fixes the web route too (same service). Tested for a client user on the phone routes. Alex to confirm he prefers this to a per-table delete policy.

## Added 2026-12-23: reply on the phone (M0 decision 7b) and push registration

- `POST /m/v1/projects/:projectId/whatsapp/conversations/:conversationId/messages` and `POST /m/v1/projects/:projectId/whatsapp/messages/:messageId/retry` are the twins of the R8 web routes: `whatsapp.send` (staff, or a client user on its own project), one audit row, the same send limit and the same window and number checks. A client user of another client project gets 404 (tested), a closed window is 409 with `reason: window_closed` (tested). Text only: the raw-upload route (R15) is not on the phone.
- The text of a reply is never logged; the audit row holds ids and the type. The request id is generated on the phone (not a secret: it only makes a double tap one message).
- `expo-notifications` is added (M4.2, approved in the M4 spec, D3). The Expo token is kept in memory and registered with `/m/v1/devices` at each launch only when the person has already allowed notifications; sign-out removes it first. A tap opens a screen only through `routeForPush` (kind and UUIDs, anything else opens the Overview).
- Review fix 2026-12-23: "Turn off notifications" is kept across launches with one flag in the Keychain / Keystore (`yan.push.off`, a flag only, never a token or message), because without it the next launch would register the phone again. The app now writes three entries to disk: the session token, the trusted-device token and this flag. The device registration is removed on the api first; if that fails nothing changes and the person can try again.
