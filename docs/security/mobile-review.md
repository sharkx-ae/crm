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
| 1 | No overall per-address cap on authenticated `/m/v1` routes; only sign-in is limited | Low | Recommend a general per-address limit in `lib/http` (Alex). Web has the same property behind the BFF |
| 2 | No certificate pinning | Low | Accepted for v1: public CAs and HSTS; pinning breaks on certificate rotation and needs an app update path |
| 3 | No root / jailbreak detection | Info | Out of scope. A rooted phone can read the app's memory; the token is the same one a stolen browser session would give, and revocation is the same |
| 4 | Android hides the recents thumbnail with the secure-window flag, which also blocks screenshots (release builds only) | Info | Accepted; owner to confirm |
| 5 | A lost phone | Medium | Disable the user on the web (revokes every session) or have them reset the password. Staff phones see every client project: sign-in on a staff phone should use a device lock |
| 6 | There is no minimum-version check, so an old build cannot be forced to update | Low | `/m/v1` stays backward compatible; add `/m/v2` for a breaking change; a version gate is an Extra |
| 7 | The `yancrm://` link scheme is registered; the only handler is the push tap (M4), which opens a screen behind the session check | Info | Verified: no handler acts without a session |
| 8 | The development bypass exists in development builds | Info | Cannot reach a release build: the env check throws, the api refuses its flag, the route is not registered |

## To do before the beta
Alex reviews `lib/http/route.ts`, `plugin.ts`, `modules/auth/index.ts`, `dev-login.ts`; one pass with a proxy on a real phone to confirm no token or body in any log or URL; decide #1, #4 and #6.
