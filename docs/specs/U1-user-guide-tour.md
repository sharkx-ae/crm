# U1 · First-login guided tour
Owner: B (John) · full stack (web + api + db + tests) · Days after D23 (Extra, scheduled by Vansh) · Release none · Tracker: U1.1, U1.2, U1.3 (ids proposed, not yet in STATUS.md) · PRD: not in the PRD (Extra)

> **DRAFT. Not approved.** CLAUDE.md: anything not in the PRD is an Extra: ask first, and only after F1–F15 are done. The U1 ids need Vansh's OK. No new dependency: the tour is built on `radix-ui` (already installed: Popover) and the existing `web/src/components/ui/*`.

## Goal
The first time any user signs in (super admin, manager or client), a short step-by-step tour highlights the real screens of the app and explains what each is for; the user can skip it, resume it, and replay it later from the profile menu.

## What the tour can do (answer to "what can we put in it")
Reference: the Conalytic tour (step X of 6, dimmed page, highlighted element, card with Back / Next / close, dots).

| Capability | In this spec | Notes |
|---|---|---|
| Welcome step (centred card, no target) naming YAN CRM and the person's role | Yes | YAN CRM name; no tagline (see Proposed steps) |
| Spotlight a real element (dim the page, ring the target, card beside it) | Yes | Targets are `data-tour="<id>"` attributes on rail items, topbar, key buttons |
| Step counter "STEP 2 OF 6", progress dots, Back, Next, Skip, close (X), Esc to close | Yes | Keyboard: Enter/→ next, ← back, Esc skip |
| Different steps per role (manager vs client) and per area (agency vs project) | Yes | Steps filtered by `can()` and by what the rail actually shows (`visibleNav`) |
| Navigate between pages during the tour (e.g. Connections in the agency area, then Integrations inside a project) | Yes | Step may carry a route; the tour waits for the target to mount (timeout → skip that step) |
| Resume where the person left off (reload, other device) | Yes | Progress stored server-side |
| Never show again after finish or skip; show again when the tour content changes materially | Yes | `tour_version` per audience |
| Replay from the profile menu ("Take the tour again") | Yes | |
| Contextual mini-tours (first time on Pipeline, Inbox, Reports…) | Optional, S3 | Same engine, one extra tour id each; off by default |
| "What's new" tour for upgrades | Later | Same engine via `tour_version` bump |
| Wait for the person to click the real button (e.g. "Connect") before Next | No | Needs interaction listeners per screen; fragile. Steps are read-only |
| Video, GIF, confetti, gamified checklist | No | Not in brand guidelines; out of scope |
| Tour on the public pages / login / 2FA screens | No | Tour starts only after a full session |
| Mobile app tour (M0) | No | Separate spec; web only, but the layout must work on a phone-width browser |

## Proposed steps
Keep each tour short (staff up to 9, client 7, each step one or two lines); copy is sentence case, one or two lines, strings in the catalog.

**Manager and super admin (agency area, then a project; the counter adjusts, a manager has no Team and Audit step):**
1. Welcome: "Welcome to YAN CRM. A 1-minute tour of where things are." (no target) The tagline "One is more." is not shown on the card (brand rule: never next to a benefit line).
2. Clients (rail): your clients and their projects. A second note points at the project switcher in the top bar.
3. Connections (rail, agency area): the agency-wide view of every connected platform account and its health (Connected, Needs attention, Broken).
4. Integrations (rail, project Setup): connect this client's sources so leads arrive on their own: Meta, Google, TikTok, LinkedIn, Snapchat, WhatsApp and the website form. Points at the **Connect** button and explains the sign-in with the platform, then the states Connected, Broken and **Reconnect**. Shown in the area the person is in; if they start in the agency area the tour continues into a project (first project, or the one last used) for this step.
5. Leads and Inbox: every lead lands here; the Inbox is a read-only view of the WhatsApp conversation (no send box); assign, mark quality, follow up with tasks.
6. Pipeline and Tasks: move leads through stages; reminders keep follow-ups from slipping.
7. Reports and Overview: lead quality by source and campaign (MQL, SQL).
8. (super admin only) Team and Audit: invite managers, review who did what.
9. Finish: "You're set." Buttons: Done (the one primary button), "Replay anytime from your profile".

**Client user (project only):**
1. Welcome: "Welcome. Here you see your leads and mark their quality."
2. Overview: your numbers at a glance.
3. Leads: open a lead and mark it **MQL, SQL or Not qualified**; this is what teaches Meta and Google which leads are good. (Highlights the marking control on the first lead if one exists, otherwise the Leads item.)
4. Inbox: the conversations with your leads.
5. Integrations (read-only): which of your platforms are connected and healthy. If one shows Broken, the person is told to contact their manager; clients do not connect or reconnect accounts here unless `can()` allows it for the role.
6. Reports: how your campaigns perform.
7. Finish.

Steps whose target is missing for that user (no leads yet, feature flag off, `ready: false` item) are dropped from the count, so the counter is always honest.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Tour state: table, api, contract | U1.1 | 1 d |
| S2 | Tour engine and first-login trigger (web) | U1.2 | 2 d |
| S3 | Step catalogs per role, replay entry, i18n/RTL, tests | U1.3 | 1.5 d |

## Shared by all sub-features
- **Table (new, `modules/auth` is Alex's, so it lives in a new module `modules/tour/schema.ts`; barrel append only):** `user_tour_state` (user_id, tour_id text, version int, status `in_progress | completed | skipped`, step_index int, started_at, finished_at, updated_at). Unique (user_id, tour_id). Not tenant data: scoped by `user_id`, no `project_id`; it holds no PII. `client_access`: the user reads and writes only their own row.
- **Permissions:** any signed-in user may read/write only their own tour state (`tour.manage_own`, all three roles). No can() on content, because the catalogue is static. Super admin can reset a user's tour (`tour.reset`, S3, optional) from the team screen.
- **Audit:** none for progress (noise). `tour.reset` by an admin is audited.
- **Contract (own `contracts:` commit, then `node scripts/sync-contracts.mjs`, tell Alex):** `TourState { tourId, version, status, stepIndex }`, `TourProgressInput`.
- **Routes (api):** `GET /me/tours` → states; `PUT /me/tours/:tourId` body `{ version, status, stepIndex }` (idempotent upsert, step index only moves within the catalogue). Zod at the boundary.
- **Files:** `api/src/modules/tour/{schema,service,index}.ts`, `api/src/routes/tour.ts`, `api/src/contracts/tour.ts`, `web/src/components/tour/{tour-provider,tour-card,tour-spotlight,steps}.tsx`, `web/src/lib/tour/catalog.ts`, `web/messages/en/tour.json`, tests beside code.

## S1 · Tour state
**Person story:** As any user, my tour progress is remembered across reloads and devices so that I am never nagged after finishing.
**Server Actions → api routes:** the two routes above through `web/src/lib/api`; the BFF reads the state during the shell's server render so the first paint knows whether to start the tour (no flash).
**Rules:** a row is created lazily on first start. `completed` and `skipped` are both final for that `version`; a higher catalogue version creates a fresh `in_progress` only for **major** bumps (a constant per tour id in code); ordinary copy edits keep the version. **Decision (draft default, Vansh may change):** accounts that exist when this ships are **not** interrupted: the migration inserts a `skipped` row for every existing user, so only users created afterwards get the automatic tour. Existing users can still replay it from the profile menu.
**Errors:** unknown `tourId` → `tour_unknown` (400, no UI); any failure to save never blocks the app: the tour keeps working locally and retries on the next step (generic toast only on repeated failure).
**Done when:** a new user has no row; PUT creates and updates it; GET returns it; another user cannot read or write it.
**Tests:** service integration against Postgres; RLS/ownership test (user A cannot touch user B's row); invalid step index rejected.

## S2 · Tour engine and first-login trigger
**Person story:** As a new user, right after my first full sign-in, I see a welcome card and can walk through the app or skip it.
**Screens (web):**
- A `<TourProvider>` mounted in `app-shell.tsx` (below the session guard, so never on login/2FA/public pages). It starts automatically when the state is "not started" or `in_progress`, **after** the page has settled (shell mounted, target found or welcome step), never during a forced flow such as set-password or 2FA enrolment.
- Overlay: full-screen dim using a role utility for the scrim (no hex), a 3px ring from the `focus` role around the target with 8px padding and radius 14, and the card (panel radius 20, Sora title, Manrope body, mono caps "STEP 2 OF 6", dots, Back, Next). The Next on the last step reads "Done" and is the single Spectrum primary button with a Deep Void label. Close (X) and "Skip tour" are plain buttons.
- Card placement: Radix Popover anchored to the target, auto-flips; falls back to a centred card when the target is missing, hidden (collapsed rail on small screens) or off-screen. On the collapsed icon rail the tour **opens the rail** for the step (or anchors to the icon) so labels are visible.
- Focus is trapped in the card, returned to the previously focused element on close, `aria-live="polite"` announces "Step 2 of 6: …", the target gets `aria-describedby`. `prefers-reduced-motion`: no animation. Page scroll locked while the card is open, target scrolled into view.
- Phone-width: card docks to the bottom as a sheet, no spotlight ring on elements inside the hidden rail (steps point at the bottom/top nav instead).
**Rules:** one tour at a time; opening a modal/drawer elsewhere pauses it; route changes during the tour keep the step; closing = `skipped`; finishing = `completed`; reload resumes at the stored step. Never auto-start when the URL is deep-linked to a task the person arrived for from an email (inbox/lead link): start on the next visit to the overview instead. Progress is saved on every step change (debounced), final state saved immediately and also on `pagehide`.
**Errors:** target not found within 1.5 s → that step is skipped silently and the counter adjusts; the tour never throws into the app (error boundary around the provider).
**Done when:** a never-seen user sees the tour once after sign-in; Skip/X/Esc end it permanently; Back and Next work; reload resumes; keyboard-only completion works; no layout shift or flash on first paint.
**Tests:** component tests (render, next/back/skip, missing target skip, focus return, Esc); Playwright path: new user signs in → tour appears → Next through all steps → Done → reload → no tour.

## S3 · Step catalogs, replay, languages
**Person story:** As a user, I get steps that match my role, in my language, and I can replay the tour whenever I want.
**Screens (web):** steps defined in `web/src/lib/tour/catalog.ts` as data: `{ id, target: 'rail.integrations', route?: 'integrations', roles: [...], when?: 'hasLeads' | …, titleKey, bodyKey, placement }`. Catalogue builders reuse `visibleNav(role, area)` so a hidden or not-ready feature never appears in the tour. Profile menu gets "Take the tour again" (resets own state to step 0, starts immediately). Optional (admin only): "Reset tour" on a user row in Team.
**Rules:** strings in `messages/<locale>/tour.json` (English first, AR/FR at the freeze); the card uses logical properties only, arrows and Back/Next icons mirror in RTL, numerals follow the locale. Copy never mentions SHARKX CRM as the product name (it is **YAN CRM**); "Powered by SHARKX" only as the plain label if shown.
**Errors:** none user-facing.
**Done when:** manager, super admin and client each see only their own steps; replay works; a locale switch changes the tour text; RTL checked.
**Tests:** catalogue test per role (every target id exists in the rendered rail/topbar; no step for a hidden item); i18n key completeness test; one e2e per role family (staff, client).

## Acceptance criteria (for approval)
- [ ] The tour starts automatically on the first full sign-in for every role and never again after finish or skip.
- [ ] Steps are role-specific and only reference things that role can see.
- [ ] Progress survives reload and device change; replay is available from the profile menu.
- [ ] Skip, close, Esc, Back and Next all work with keyboard and screen reader.
- [ ] RTL and phone width checked; strings in catalogue; no new dependency; `node scripts/verify.mjs` passes.

## Dependencies
F2a (shell, i18n), F1c (auth session, force-password and 2FA flows must end before the tour starts), F2c (AR/FR/RTL freeze for translations), F4b/F13 screens must exist for their steps to be included. Fixtures: none beyond seeded users.

## Edge cases
- User with no project assigned yet (new client user): tour covers only what is visible; steps for leads/reports wait until they exist (dropped, not shown empty).
- Two tabs open: last write wins; a finished state in one tab stops the tour in the other on its next save.
- Impersonation or "view as client" by a manager (if present): never start or save tour state for the viewed identity.
- Session expiry mid-tour: state saved up to the last step; resumes after sign-in.
- Theme: the dim scrim and ring read correctly in dark (default) and light.

## Out of scope
Interactive "do it yourself" steps that wait for a click; videos and GIFs; contextual per-screen hints (only optional S3 mini-tours behind a flag); in-app help centre or chatbot; mobile app tour (M0); analytics on tour drop-off (an Extra of its own); email onboarding sequences.

## Test plan
Service and ownership tests (api); component tests for the engine; catalogue-vs-nav consistency test; Playwright: staff first login, client first login, skip, resume after reload, replay; manual RTL and phone-width pass.
