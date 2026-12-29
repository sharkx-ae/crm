# M0 · YAN CRM mobile app (iOS + Android, React Native)
Owner: M (one mobile developer, full stack for the mobile parts) · Days 31–62 · Release 5 · Tracker: none yet (own checklist in `docs/plan-data.js`; tracker IDs need approval) · PRD: **Extra, not in F1–F15. Needs SHARKX written approval before M2 starts.**

> **Updated 2026-12-23** to match what web shipped after this plan: R7 (WhatsApp photos), R8 (staff and client users reply inside the 24 h window), R9 (inbox tabs, starred chats, delete a chat), R13 (overview layout), R15 (videos, voice notes and documents; send one file) and F7 (8-column CSV template). The changes are in "In / out", decision 7, M5 and "Rules that carry over". Nothing is built yet.

## Goal
A client user and SHARKX staff can sign in on their phone, see leads, mark them MQL / SQL / Not qualified, read chats (and reply, if decision 7 says so) and see their tasks. No push notifications in v1 (parked). Same backend, same rules, same data isolation as the web portal.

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
7. **WhatsApp reply on the phone (new 2026-12-23).** When this plan was written, sending was out under the SOW. [R8](R8-whatsapp-send-message.md) (approved 2026-12-21) now lets staff and the client's own users send a one-to-one reply inside the 24 h window, and [R15](R15-whatsapp-media-and-documents.md) (approved 2026-12-22) lets that reply carry one photo, video or document. Both are change orders on web. Options:
   - **a. Read-only inbox in v1 (as planned).** The thread shows every message kind (below), with a note that replies are made on web. No extra days.
   - **b. Text reply in v1 (recommended).** Same route, rules and ticks as R8, through `/m/v1`: composer, Send, delivery ticks, retry, the window-closed and number-not-connected states. About **+2 d** on M5. A client user on the move is the main reason to have a phone app.
   - **c. Text and one file (R15) in v1.** Adds the native photo, camera and document pickers (new dependencies), a raw-bytes upload route under `/m/v1` with the R15 caps (photo 5 MB, video and document 16 MB) and the "type comes from the bytes" check, which stays server-side. About **+4 d** on M5.

   **Taken 2026-12-23: b**, when Vansh asked for all mobile development except M6 to be completed (the recommended option; no new dependency). Built: text reply, ticks, retry, window and number states. Not built: the file (c).

   Whichever option: no bulk, broadcast, scheduled or automated sending, no templates (R8 S2 is not built), no voice-note recording (R15 D3).
8. **Opening a document on the phone (new 2026-12-23).** R15 serves documents as a download (`Content-Disposition: attachment`), and decision 5 says nothing goes to disk. Recommended: download the document into the app's temporary cache only to hand it to the system preview or share sheet, delete it when the preview closes and on sign-out, and never into Photos or Files on its own. The alternative (no documents on mobile, show a "Open on web" label) needs no exception to decision 5. **Taken 2026-12-23: the alternative** ("Open it on the web portal."), because the preview needs a new package; reopen it if a preview is wanted.

## In / out of v1
**In:** sign-in exactly as web (password + emailed code, trusted device, reset), leads list and filters, lead detail, client marking (MQL / SQL / Not qualified + reason), staff assign and notes, tasks (staff), inbox, overview numbers, dark theme. English only in v1; Arabic/French with RTL is optional (M6).
- **Inbox (as web after R7, R9, R15):** chat list with the four tabs **Unread, All, Recent** (a message in the last 7 days) and **Starred** (per user); star and unstar a chat; a thread that shows text, photos, videos, voice notes and documents, the "Too large to show here" state for a file over 16 MB, and the label for kinds that are not shown (stickers, locations, unsupported). Reply: see decision 7.
- **Overview (as web after R13):** the same tiles (at most 6: five for staff, a sixth "Waiting for review" for a client), then Needs attention (staff) or Waiting for review (client), then the other panels in R13's phone order. No new numbers on mobile.

**Parked (decided 2026-12-13):** push notifications (M4), a notification list and biometric unlock. Unparking needs approval.
**Changed 2026-12-27:** Vansh asked for the rest of the CRM in the app. Pipeline, contacts, integrations, settings, reports with import and export, client projects, team and the audit log now have their own specs; start at [M13](M13-mobile-menu-and-shared-rules.md). The list below is the v1 decision and still holds for what those specs leave out.
**Out (stay on web):** connect wizard and OAuth, integrations hub (WhatsApp number cards, reconnect and **delete a number**, R7), automation rules, pipeline board and editor (R11), reports (R14), audit log, team and client project admin (creating a client project, inviting its client users), settings (R12), **CSV import** (now the 8-column template of F7) and export, conversion mapping, **delete a chat** (R9, staff), delete a lead or a contact (L7, R5), client website icon (R5). WhatsApp sending is decision 7.

## Sub-features
| # | Spec | What it delivers | Days | Est. |
|---|---|---|---|---|
| M1d | Mobile design | Screens at three phone sizes with every state, navigation map, brand applied for a phone, open design decisions, Vansh approval. Rules: [M0d](M0d-mobile-design.md) | D31–32 | 2 d |
| M1 | Foundation | Expo app, EAS, folders, brand theme and fonts, i18n (EN), typed api client, contracts sync script, tab bar, stack and bottom-sheet shell, safe areas and keyboard handling, error and empty states, mobile checks in `scripts/verify.mjs` | D33–35 | 3 d |
| M2 | Mobile API + sign-in | `/m/v1` route group and `access: 'mobile'` guard; same sign-in as web (password, emailed code, reset, invites, trusted device) and the same session rules, carried by a bearer token; secure storage; rate limits; tests that a mobile token cannot reach another client | D36–40 | 5 d |
| M3 | Leads and marking | Lead cards in a virtualised list, tabs, search, filter chips and sheet, lead detail as a pushed screen, client marking with reason, staff assign and notes, pull to refresh, pagination | D41–45 | 5 d |
| M5 | Inbox, tasks, overview | Inbox with the R9 tabs and star, every message kind in the thread (R7, R15), reply per decision 7; staff tasks with due and done; overview as R13 (max 6 tiles, Needs attention) | D46–50 | 5 d (+2 d for 7b, +4 d for 7c) |
| M7 | Hardening and beta | Security review (token storage, TLS, logs without PII), Maestro smoke flows, TestFlight and Play internal beta with SHARKX, store assets and privacy labels | D51–55 | 5 d |
| M9 | Device and screen compatibility | Check and fix the app on iPhone (SE to Pro Max), iPad, Android tablets and foldables (open, closed, split-screen, rotation). Spec: [M9](M9-device-compatibility.md) | D56–57 | 2 d |
| M6 | AR / FR, RTL, accessibility (**optional**) | Arabic and French catalogs, RTL layout pass, native reviewer. Skip it and v1 is English only (accessibility is not here: it is in v1) | D58–59 | 2 d |
| M8 | Store release | Submission, review fixes, demo account for the Apple reviewer, phased rollout. Outside the build. D60–64 if M6 is built | D58–62 | 5 d |
| M4 | Push notifications (**parked**) | Not in v1. Device tokens, worker job, APNs/FCM. Placeholder dates only; needs approval to start | D63–67 | 5 d |

## Rules that carry over
- Roles `super_admin`, `manager`, `client` only. Client users get client-safe projections; no notes or pipeline. Since R16 they see owners and have tasks (M10 S7).
- Every mutation: `can()` check + audit row. Zod at every boundary. Errors as `AppError(code, status)` mapped to translated messages.
- Webhook and queue rules unchanged. No tokens, PII or message bodies in logs, push payloads or crash reports.
- **WhatsApp on the phone (R7, R8, R9, R15):** reading needs `chat.read`, starring is per user, replying needs `whatsapp.send` (staff, and a client user on their own project only), deleting a chat needs `contact.delete` and stays on web. Media is fetched from the same message-media route through `/m/v1`, keeps `private, no-store`, and is held in memory only (decision 8 for documents). File names are customer content: never in logs, crash reports or analytics. A reply uses the same double-submit request id and window and number checks as web; the app never retries a send on its own beyond what the server's retry allows.
- No physical-direction styles: use `start` / `end`, never left / right, so RTL works.
- **Accessibility is in v1** (screen reader labels, Dynamic Type, touch targets, contrast, Reduce Motion), not in optional M6. Store review and real users need it.
- UI follows the YAN brand skill: dark by default, one Spectrum primary button per view, Sora / Manrope / JetBrains Mono, radius 20 panels and 14 controls, no emoji icons.
- **R6 alignment ([R6](R6-client-projects.md)):** the workspace is a **client project**; **client** and **client user** mean the signed-in person (the `client` role). Mobile strings use the same words as web: "client project" for the tenant (project picker, empty states, errors), "client" only for the person. Creating a client project stays on web (super admin). A client project can exist with **no client user**, so staff screens must handle it: Overview, Leads and Inbox work as normal, and "client marked" activity is simply absent. Since R17 a client user can be in several client projects and then sees the picker (M10 S8). No new mobile route, contract or permission comes from R6; mobile reads `firstUser`-free projects through the same `/m/v1` shapes. The store reviewer demo login must be a client user on a seeded client project.
- Names stay: cookie and platform-facing names do not change; the app is called **YAN CRM** (store name needs a check: "powered by SHARKX" as plain text label).

## Risks
- **Apple review** can bounce on login-only apps (reviewer needs a working demo account, privacy policy URL, data deletion route). Plan one resubmission.
- **Single developer:** no second reviewer for auth. Ask Alex to review M2 before it merges. Auth rules do not change, only the token carrier.
- **Dilutes the plan's overall percentage** (new specs start at 0%). Release 5 is separate from the web build.

## Out of scope
Push notifications, biometric unlock, white-label, WhatsApp sending beyond decision 7 (templates, bulk, broadcast, scheduled or automated messages, voice-note recording), offline mode, biometric-only login, a separate tablet design (M9 only checks and adapts the phone layout), light theme, widgets, Apple Watch, in-app purchases, deep admin screens.
