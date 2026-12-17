# M0 · YAN CRM mobile app (iOS + Android, React Native)
Owner: M (one mobile developer, full stack for the mobile parts) · Days 31–62 · Release 5 · Tracker: none yet (own checklist in `docs/plan-data.js`; tracker IDs need approval) · PRD: **Extra, not in F1–F15. Needs SHARKX written approval before M2 starts.**

## Goal
A client user and SHARKX staff can sign in on their phone, see leads, mark them MQL / SQL / Not qualified, read chats and see their tasks. No push notifications in v1 (parked). Same backend, same rules, same data isolation as the web portal.

## Verdict: complexity
**Medium. The backend is about 80% reusable; the work is the mobile edge, not the business logic.** Estimate for one developer with Claude Code: **about 3.5 weeks to a beta (D55), then the device check (M9) and store release D58–62, or D58–64 with M6. Tight for one developer: it assumes the web services stay untouched and the scope above does not grow.**

| Why it is easier than a fresh app | Why it is not trivial |
|---|---|
| Services (`api/src/modules/*/service.ts`) hold all logic, `can()` and audit. Mobile calls the same ones. | **The api is private.** Every non-public route needs `x-internal-token`, a secret that cannot live in an app. A public mobile route group is needed (M2). |
| Zod contracts in `api/src/contracts` give typed responses; the app can use a synced copy like web does. | **Auth is cookie-based** (`__Host-sharkx_session`, set by Server Actions only). A phone needs a bearer session, refresh and revoke, plus secure storage. |
| RLS is in the database, so a bug in a mobile route cannot leak another client's data. | **Auth must stay the same as web** (decided 2026-12-13): same password + emailed code, trusted device, roles, 12 h idle / 7 d absolute sessions. Only the carrier changes: a bearer token in Keychain / Keystore instead of the cookie. |
| Client-safe projections already exist (`leads/projection.ts`). | **Stores:** Apple developer account, review, privacy labels, demo login for the reviewer, TestFlight and Play internal tracks. Calendar time, not coding time. |
| Brand tokens in `skills/yan-crm-brand-guidelines/assets/tokens.json`. | **Arabic/French RTL** on React Native needs its own pass (web CSS does not carry over). |

**Design:** the app is designed for the phone, not scaled down from the web. The rules, the web-to-mobile pattern table and the quality bar are in [M0d](M0d-mobile-design.md); spec M1d produces and gets approved the mockups before any screen is built.

## Decisions to settle first (Vansh, Alex)
1. **Extra and SOW.** Mobile is not in the SOW. Ask SHARKX in writing before M2 (CLAUDE.md: "Anything not in the PRD is an Extra").
2. **Framework: Expo (managed, EAS Build) with TypeScript.** React Native as asked, without maintaining Xcode/Gradle projects alone. Needs approval as new dependencies (the mobile app is its own project with its own `package.json`, like `web/` and `api/`).
3. **API shape (recommended): a new `/m/v1/*` route group in `api/` with `access: 'mobile'`**, bearer session token, no internal token, reusing the same services. Alternative: BFF route handlers in `web/` that forward. The alternative adds a hop and a second place for every route; not recommended. Alex owns `auth` and `lib/http`: tell Alex before M2.
4. **Scope: pragmatic subset, not web parity.** Mobile is for people on the move. See "In / out" below.
5. **Offline.** Rule "no caching of tenant data" applies server-side. On the device: in-memory only, no SQLite or disk cache of leads or messages in v1. Cleared on sign-out.
6. **Costs outside the code:** Apple Developer Program (USD 99 per year), Google Play (USD 25 once; both needed at M7 for the beta), Expo EAS plan if the free build queue is too slow.

## In / out of v1
**In:** sign-in exactly as web (password + emailed code, trusted device, reset), leads list and filters, lead detail, client marking (MQL / SQL / Not qualified + reason), staff assign and notes, tasks (staff), read-only inbox, overview numbers, dark theme. English only in v1; Arabic/French with RTL is optional (M6).
**Parked (decided 2026-12-13):** push notifications (M4), a notification list and biometric unlock. Unparking needs approval.
**Out (stay on web):** connect wizard and OAuth, integrations hub, automation rules, pipeline editor, reports, audit log, team and client project admin (creating a client project, inviting its client users), settings, CSV import and export, conversion mapping. WhatsApp sending stays out (SOW).

## Sub-features
| # | Spec | What it delivers | Days | Est. |
|---|---|---|---|---|
| M1d | Mobile design | Screens at three phone sizes with every state, navigation map, brand applied for a phone, open design decisions, Vansh approval. Rules: [M0d](M0d-mobile-design.md) | D31–32 | 2 d |
| M1 | Foundation | Expo app, EAS, folders, brand theme and fonts, i18n (EN), typed api client, contracts sync script, tab bar, stack and bottom-sheet shell, safe areas and keyboard handling, error and empty states, mobile checks in `scripts/verify.mjs` | D33–35 | 3 d |
| M2 | Mobile API + sign-in | `/m/v1` route group and `access: 'mobile'` guard; same sign-in as web (password, emailed code, reset, invites, trusted device) and the same session rules, carried by a bearer token; secure storage; rate limits; tests that a mobile token cannot reach another client | D36–40 | 5 d |
| M3 | Leads and marking | Lead cards in a virtualised list, tabs, search, filter chips and sheet, lead detail as a pushed screen, client marking with reason, staff assign and notes, pull to refresh, pagination | D41–45 | 5 d |
| M5 | Inbox, tasks, overview | Read-only chats, staff tasks with due and done, overview KPIs (max 6) | D46–50 | 5 d |
| M7 | Hardening and beta | Security review (token storage, TLS, logs without PII), Maestro smoke flows, TestFlight and Play internal beta with SHARKX, store assets and privacy labels | D51–55 | 5 d |
| M9 | Device and screen compatibility | Check and fix the app on iPhone (SE to Pro Max), iPad, Android tablets and foldables (open, closed, split-screen, rotation). Spec: [M9](M9-device-compatibility.md) | D56–57 | 2 d |
| M6 | AR / FR, RTL, accessibility (**optional**) | Arabic and French catalogs, RTL layout pass, native reviewer. Skip it and v1 is English only (accessibility is not here: it is in v1) | D58–59 | 2 d |
| M8 | Store release | Submission, review fixes, demo account for the Apple reviewer, phased rollout. Outside the build. D60–64 if M6 is built | D58–62 | 5 d |
| M4 | Push notifications (**parked**) | Not in v1. Device tokens, worker job, APNs/FCM. Placeholder dates only; needs approval to start | D63–67 | 5 d |

## Rules that carry over
- Roles `super_admin`, `manager`, `client` only. Client users get client-safe projections; no notes, tasks, pipeline or owners.
- Every mutation: `can()` check + audit row. Zod at every boundary. Errors as `AppError(code, status)` mapped to translated messages.
- Webhook and queue rules unchanged. No tokens, PII or message bodies in logs, push payloads or crash reports.
- No physical-direction styles: use `start` / `end`, never left / right, so RTL works.
- **Accessibility is in v1** (screen reader labels, Dynamic Type, touch targets, contrast, Reduce Motion), not in optional M6. Store review and real users need it.
- UI follows the YAN brand skill: dark by default, one Spectrum primary button per view, Sora / Manrope / JetBrains Mono, radius 20 panels and 14 controls, no emoji icons.
- **R6 alignment ([R6](R6-client-projects.md)):** the workspace is a **client project**; **client** and **client user** mean the signed-in person (the `client` role). Mobile strings use the same words as web: "client project" for the tenant (project picker, empty states, errors), "client" only for the person. Creating a client project stays on web (super admin). A client project can exist with **no client user**, so staff screens must handle it: Overview, Leads and Inbox work as normal, and "client marked" activity is simply absent. A client user always has exactly one project, so the client tab bar never shows a picker. No new mobile route, contract or permission comes from R6; mobile reads `firstUser`-free projects through the same `/m/v1` shapes. The store reviewer demo login must be a client user on a seeded client project.
- Names stay: cookie and platform-facing names do not change; the app is called **YAN CRM** (store name needs a check: "powered by SHARKX" as plain text label).

## Risks
- **Apple review** can bounce on login-only apps (reviewer needs a working demo account, privacy policy URL, data deletion route). Plan one resubmission.
- **Single developer:** no second reviewer for auth. Ask Alex to review M2 before it merges. Auth rules do not change, only the token carrier.
- **Dilutes the plan's overall percentage** (new specs start at 0%). Release 5 is separate from the web build.

## Out of scope
Push notifications, biometric unlock, white-label, WhatsApp sending, offline mode, biometric-only login, a separate tablet design (M9 only checks and adapts the phone layout), light theme, widgets, Apple Watch, in-app purchases, deep admin screens.
