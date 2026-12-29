# M2 + M3 · Mobile api and sign-in, then leads and marking: one technical spec
Owner: M (mobile) · Days 36–45 · Release 5 · Parents: [M0](M0-mobile-app.md), [M0d](M0d-mobile-design.md), [M1](M1-mobile-design-and-foundation.md) · Tracker: none (checklist in `docs/plan-data.js`, items M2.1–6 and M3.1–6)
Written 2026-12-14 against `master` at `59df11a`, after the pull that brought the **R6 wording rule** (`72afa77`). Requested and executed in one go by Vansh.

## Goal
1. **M2.** A client user or SHARKX staff member signs in on the phone **exactly as on the web** (password, emailed code, trusted device, 12 h idle / 7 d absolute session), and the phone can call the api without the internal token, through a new `/m/v1` route group that runs the **same services, the same `can()` rules and the same audit rows**.
2. **M3.** On top of it: the Leads tab (list, tabs, search, filters, pagination), lead detail (client-safe for a client user), client marking (MQL / SQL / Not qualified with a reason), staff assign and notes.

## Gates and what is not decided here
- **SOW:** M0 says SHARKX must approve the Extra in writing before M2. Vansh instructed the build on 2026-12-14; the written approval is still needed **before any store build**. The `/m/v1` routes deploy with `master` to staging, so they are real, rate-limited, public routes from that day.
- **Alex** owns `lib/http` and `auth`; **John** owns `leads` and `projects`. The changes in their modules are small and additive (§2.5). They go in their own commits and each owner is told before the push (CLAUDE.md).
- **No new dependency** in `app/` or `api/`. FlatList, core `TextInput` one-time-code autofill and `Linking` are enough. Haptics and a native date picker are not added (see §4.4).

## 1 · Decisions
| # | Question | Decision | Why |
|---|---|---|---|
| D1 | How does a route become mobile? | A `channel: 'mobile'` field on `defineRoute`, **not** a new access level. The url must start with `/m/v1/`, and no other route may | One declaration site keeps access, validation, `can()` and audit exactly as today; the plugin refuses a mistake at boot |
| D2 | The token | The **existing opaque session token** (256 bit, sha256 stored), sent as `Authorization: Bearer`. No JWT, no new table, no new expiry rule | M0: "auth must stay the same as web". Revoke, rotation and password-change revoke all work unchanged |
| D3 | The internal token | A `mobile` route needs **no** `x-internal-token`; every other route still returns 404 without it. A mobile route ignores `x-session-token` and `x-client-ip` | A phone cannot keep a secret; and a caller must not be able to forge the address the rate limits use |
| D4 | Client address | The socket address (Railway sets one trusted hop), as for any public route | Same login rate-limit buckets as web |
| D5 | Trusted device | The device token travels in `x-device-token` and lives in Keychain / Keystore under its own key | Same service, same 30 / 90 day rule |
| D6 | Reset and invite | Open the web page in the browser (M0d decision D9). **No** `/m/v1` reset or invite routes | Less public surface; same code as web |
| D7 | Which project | A client user: its only project (`session.projectIds[0]`), no picker. Staff: pick a **client project** (R6 wording) from `GET /m/v1/projects/options`, kept in memory | Leads need a `projectId`; web's switcher does the same |
| D8 | Paging | `page` and `limit` 20 as on web; the list appends the next page on scroll end; `total` and `counts` come with each page | No new api shape |
| D9 | Date filter | Presets (all time, last 7 days, last 30 days) turned into the api's `from` / `to` days in the project's time zone | A native date picker is a dependency; presets are what people use on a phone |
| D10 | Drift between web and mobile routes | A parity test: every `/m/v1` route has a web twin with the **same** response schema, the same audit declaration and the same `can()` action | The mobile routes are copies of declarations; the test fails if they diverge |

## 2 · M2: the api and sign-in

### 2.1 Route group `/m/v1` (new module `api/src/modules/mobile`)
| Method and path | Access | Same as web | Service |
|---|---|---|---|
| `POST /m/v1/auth/login` | anon | `POST /auth/login` | `login` |
| `POST /m/v1/auth/code/verify` | pending | `/auth/code/verify` | `verifyCode` |
| `POST /m/v1/auth/code/send` | pending | `/auth/code/send` | `resendCode` |
| `POST /m/v1/auth/logout` | pending | `/auth/logout` | `logout` |
| `GET /m/v1/me` | pending | `/me` | `getMe` |
| `GET /m/v1/projects/options` | session, `self` | `/projects/options` | `listProjectOptions` |
| `GET /m/v1/leads` | session, `lead.read` | `/leads` | `listLeads` |
| `GET /m/v1/leads/:id` | session, `lead.read` | `/leads/:id` | `getLead` |
| `POST /m/v1/leads/:id/status` | session, `lead.mark`, audit one | `/leads/:id/status` | `markLead` |
| `POST /m/v1/leads/:id/assign` | session, `lead.assign`, audit one | `/leads/:id/assign` | `assignLead` |
| `GET` and `POST /m/v1/leads/:id/notes` | session, `chat.note` | `/leads/:id/notes` | `listLeadNotes`, `addLeadNote` |

Inbox, tasks and overview routes are M5. Every response schema is the web one (`contracts/*`, unchanged: **no contract change in M2 or M3**).

### 2.2 `defineRoute` and the plugin (Alex's `lib/http`)
- `RouteSpec.channel?: 'mobile'`. `defineRoute` throws at boot if a mobile url does not start with `/m/v1/`, or a non-mobile url does.
- The plugin's internal-token hook skips `channel === 'mobile'` and, for those, does **not** read `x-client-ip`.
- The session token is read from `Authorization: Bearer <token>` for a mobile route, from `x-session-token` for every other route. The login route's "forwarded old session" follows the same rule.
- Responses keep `cache-control: no-store` (only `access: 'public'` loses it, and mobile routes are not `public`).

### 2.3 Security properties to hold (each has a test, §5)
1. No internal token, no bearer: a mobile session route answers 401, an unknown path 404.
2. A web route still answers 404 without `x-internal-token`, even with a valid bearer.
3. A bearer does not work on a web route, and `x-session-token` does not work on a mobile route.
4. A client user asking for another project's lead list, detail, marking or notes gets 404, never data (the existing `can()` rule, now reached through the phone).
5. A client user's lead shape is the client allowlist; staff get the staff shape; a client cannot assign or read notes (403).
6. A pending (code not yet entered) token cannot read leads.
7. A rotated or logged-out token is dead on the next call; changing the password revokes it (unchanged service rules).
8. A forged `x-client-ip` does not change the login rate-limit bucket on a mobile route.
9. Every mutating mobile route writes the audit rows its declaration promises (the route runner already asserts it in tests).

### 2.4 The app (sign-in, session)
- **Token store:** `secureTokenStore` (Keychain / Keystore, written in M1) holds the session token; a second key holds the device token. Nothing else is written to disk.
- **Session provider** (replaces the M1 stub): on launch it reads the token and calls `GET /m/v1/me`; `active` → tabs, 401 → sign-in. Sign-out calls `/auth/logout`, clears both session state and the token, and empties every in-memory list.
- **401 anywhere:** the client's `onUnauthorized` clears the session and shows sign-in with "Your session ended. Sign in again to continue."
- **Screens (as designed in M1d):** sign-in (email, password, errors, locked, offline), emailed code (6 boxes, one-time-code autofill, numeric keypad, paste, resend timer from `expiresAt`, "Trust this device for 30 days"), forgot password (a sheet that opens `{webUrl}/reset` in the browser). The M1 "Preview as" buttons stay in development builds only.
- **Wording:** the same catalog words as web; `rate limited` shows the retry time; a wrong password and an unknown email look the same (the api already answers one 401).

### 2.5 Edits in other owners' modules (additive, own commits, owner told)
| File | Owner | Change |
|---|---|---|
| `api/src/lib/http/route.ts`, `plugin.ts` | Alex | `channel: 'mobile'`, §2.2 |
| `api/src/modules/auth/index.ts` | Alex | export `login`, `verifyCode`, `resendCode`, `logout`, `getMe` (already written, only not exported) |
| `api/src/modules/leads/index.ts` | John | export `getLead`, `markLead`, `assignLead` |
| `api/src/modules/projects/index.ts` | John | export `listProjectOptions` if not exported |
| `api/src/app.ts` | Alex | register `mobileRoutes` |

## 3 · M3: leads and marking (the app)
### 3.1 Screens (as designed in M1d; sizes 390 / 360 / 375; every state)
- **Leads tab:** header, search field, **status chips** (All, New = `unreviewed`, MQL, SQL, Not qualified, each with its count), filter button, cards in a `FlatList`, pull to refresh, "20 of N", skeleton on first load, empty ("No leads yet"), no results ("Clear filters"), error with Retry, offline banner with the list still readable. Staff also see a **client project** chip that opens a picker sheet (search, "No client projects yet" with no create button, R6).
- **Filters sheet:** source chips (only the sources the page returned), owner (staff), received preset; one primary "Show N leads" and "Clear".
- **Lead detail (pushed):** name, source chip, status with dot, time; contact rows that call or email; form answers; client project's definition of MQL / SQL; staff add owner, notes and timeline. **Mark lead** is the screen's one primary button, pinned to the bottom.
- **Mark sheet:** three large choices; "Not qualified" shows the project's reasons as chips, a reason is required before the primary enables; saving, error, success toast "Marked as MQL". Offline: the button is disabled and says why.
- **Staff only:** assign sheet (active managers from the detail's `owners`, "Unassigned"), add-note sheet (multiline, keyboard-aware, primary pinned above the keyboard), notes list on the detail.

### 3.2 Data layer (no library)
`useResource(load)` (loading, error, data, refresh) and `usePagedList` (pages, `total`, `counts`, append, refresh, reset on filter change, ignores a stale response) in `app/src/lib/data`. A query key change cancels the previous result. In-memory only; cleared at sign-out (M0 decision 5).

### 3.3 R6 wording (from the pull)
The tenant is a **client project** in every title, picker, empty state and error; "client" only names the person. The client user's tab bar never shows a picker. A project with no client user shows nothing special. Keys stay parallel to `web/messages/en`.

### 3.4 Not in M3 (and why)
Swipe action on a card (optional in M0d), haptics (`expo-haptics` is a new dependency: one small package, asked at review), FlashList (decided with a 1,000-lead run on a real phone; FlatList with `removeClippedSubviews` and a stable `keyExtractor` until then), a native date picker (D9), tasks, inbox and overview (M5).

## 4 · Files
`api/src/modules/mobile/{index,routes,bearer}.ts` + tests · `api/src/lib/http/{route,plugin}.ts` · `app/src/lib/api/endpoints.ts` (typed calls) · `app/src/lib/session/*` (provider, device store) · `app/src/lib/data/*` · `app/src/lib/format/{time-ago,day-range}.ts` · screens under `app/src/app/` (`sign-in`, `code`, `(tabs)/leads`, `lead/[id]`, sheets `lead-filters`, `lead-mark`, `lead-assign`, `lead-note`, `project-picker`) · components under `app/src/components/leads/` · `app/messages/en/{auth,leads}.json` · mockups updated to the R6 words (`docs/mobile`).

## 5 · Tests
- **api (`modules/mobile/*.test.ts`, real Postgres like the rest):** the nine properties of §2.3; the full sign-in through `/m/v1` (login → code → me → logout, trusted device skips the code); lists, detail, mark, assign and notes through the phone for a client user and for staff; the parity test (D10); `defineRoute` refuses a mobile url outside `/m/v1` and a web url inside it.
- **app (Vitest):** `endpoints` against fake fetch (paths, bearer, bodies, parsing with the shared contracts); the session provider's pure state machine (restore, sign-in, code, expiry, sign-out); `usePagedList` reducer (append, reset, stale response); time-ago and day-range (time zones); filter query building; the three lint checks stay green.
- **By hand on a phone (not automatable here):** one-time-code autofill, the native sheets with a keyboard, a 1,000-lead scroll.

## 6 · Acceptance (state on 2026-12-14; the plan percentages come from here)
**Verified:** the full api suite (146 files, 2,405 tests, 0 failed, run alone); 24 mobile api tests (sign-in, the nine properties of §2.3, client and staff lead routes, web/mobile parity, a sentinel that every mobile route is requested); the app's 100 Vitest tests, typecheck, the three lint checks and a Metro bundle for iOS and Android; the app's web build driven end to end against the real api in a browser (sign-in, emailed code, Overview, Leads with real counts, detail, marking MQL and Not qualified with a required reason, a staff note, the assign sheet) with no console errors, as a client user and as staff.
**Also verified (browser, demo api):** sign-out (confirm sheet, back to sign-in, Back does not return), search with no results and clear, the New tab, the source filter, saving an assign. Vansh confirmed the app on a phone using the development sign-in (client and staff).
**Not verified:** the password and emailed-code screens on a phone (no accounts exist yet; one-time-code autofill untested), the app staying signed in after a restart, page 2 of the list (the largest demo client project has 11 leads), 1,000 leads, a screen reader and 200% text on a device.

**M2** — [x] M2.1 · [x] M2.2 · [ ] M2.3 token in Keychain / Keystore: works on a phone through the development sign-in, staying signed in after a restart not confirmed · [x] M2.4 · [ ] M2.5 Alex reviews before merge · [ ] M2.6 sign-in screens: development sign-in confirmed on a phone, password and code screens not
**M3** — [ ] M3.1 list, tabs, search, filters, pagination: all checked except page 2 (tests only) · [x] M3.2 lead detail, client-safe · [x] M3.3 marking with a required reason · [x] M3.4 staff assign and notes · [ ] M3.5 virtualised list, detail pushed, marking as a sheet: works on a phone, 1,000-lead scroll untested · [ ] M3.6 matches the mockups: looks right on a phone, screen reader and 200% text untested

**Found while testing, now fixed:** the web build crashed at launch because `expo-secure-store` has no web implementation (the token store now falls back to memory on web and treats a failed keystore read as "no session"); `tests/http/negative.test.ts` assumed every non-public route needs the internal token, so it now covers web routes and has its own cases for the phone's.

## 7 · Risks
- **A new public surface.** The auth routes are reachable by anyone on the internet once deployed. Mitigations are the unchanged ones (rate limits on email, address and address-only, one generic 401, hashing cost) plus the tests above; Alex's review (M2.5) is the control.
- **Copied route declarations drift.** Covered by D10.
- **Staff phones hold staff-wide data.** Staff sessions see every client project; the session lifetime is the web's, nothing is cached on disk, and sign-out clears memory. A device-loss story (revoke sessions from the web) is the web's existing "disable user".
- **No device for the autofill and sheet checks in this session.** Listed under "By hand".

## 8 · Out of scope
Inbox, tasks, overview (M5), push (parked), biometrics, offline cache, AR / FR (M6), light theme, tablets, creating or editing client projects, CSV, anything in `contracts/`.
