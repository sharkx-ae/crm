# M13 · The full CRM in the app: menu and shared rules

Owner: M (mobile) · Branch: `app-changes` · Parents: [M0](M0-mobile-app.md), [M0d](M0d-mobile-design.md) · Tracker: none (do not invent an id)

**Requested by Vansh on 2026-12-27.** Status: S1 built on `app-changes` on 2026-12-27 (rows are added as their screens arrive); not run on a device. This replaces M0's "Out (stay on web)" for the areas below.

## Goal

Everything a person can open on the web can be opened in the app, with the same permissions and the same words. Daily work stays on the four tabs; the rest is one tap away in a menu.

## The specs

| Spec | Area | Who sees it |
|---|---|---|
| **M13** (this one) | Menu, shared rules | Everyone |
| [M14](M14-mobile-pipeline.md) | Pipeline | Staff |
| [M15](M15-mobile-contacts.md) | Contacts | Staff |
| [M16](M16-mobile-integrations.md) | Integrations, connections | Everyone; Connections is staff only |
| [M17](M17-mobile-project-settings.md) | Client project settings | Staff |
| [M18](M18-mobile-reports-import-export.md) | Reports, export, lead import | Everyone |
| [M19](M19-mobile-clients-team-audit.md) | Client projects, team, audit log | Client projects: staff. Team and audit log: super admin |
| [M20](M20-mobile-verified-links.md) | Verified links on `tech.sharkx.ae`; needed before M16 S2 | No screen of its own |
| [M21](M21-mobile-demo-to-production.md) | From demo to production: remove demo code, go live, test every connector. Run it last | No screen of its own |

**Build order:** M13, M14, M15, M18 S1, M16 S1, M19 S1, then the rest. The first ones are daily work; the later ones are occasional admin jobs. Each spec can ship on its own.

M12 is the splash screen; it exists on `app-changes` only.

## Before you start

1. Merge `origin/master` into `app-changes` and finish M10 S7 and S8 (owners and tasks for clients, several client projects). M14 also needs the lead card of M10 S4, and M15 the person block of M10 S9.
2. Run `node scripts/sync-contracts.mjs`. Every request and response shape in M14 to M19 already exists in `api/src/contracts`, except the audit answer without `meta` (M19 S3). Add that in its own `contracts:` commit.

## The mockups

Build M11 and M13 to M19 to look like the mockups: `docs/mobile/mockups.html` on `app-changes` (open it in a browser; tap a screen to move through it). Its source is `mockups.screens.js`; rebuild with `node docs/mobile/build-mockups.mjs`.

- **The mockup decides the look:** layout, order, spacing, cards, sheets, pills, icons and where the primary button sits.
- **The spec decides the rest:** what it does, who may do it, limits, and the words (from the web's strings). Names and numbers in the mockup are invented.
- If the two disagree on anything else, ask Vansh. Do not choose silently.
- When a layout changes, change the mockup in the same push.

**Where the spec wins today:**

| Spec | Mockup | Build |
|---|---|---|
| M18 S1 | "More charts" and "Breakdown" are separate views, to fit one phone | One scrolling screen, in the spec's order |
| M17 S3 | The log has no "Retrying" chip and no attempts | Both |
| M16 S1 | CSV import says "Not connected" | The same status as the web |
| M11 S2 | Support is a row in the Menu | As drawn; it replaces M11's button |

**In the specs but not drawn:** the Google customer ID step (M16 S3), "Setup not finished" with Continue (M16 S3), "Move to" on a lead opened from Pipeline (M14 S3), Export on Leads (M18 S2), "Show as table" (M18 S1), and tablets (M9). Follow the nearest drawn screen.

**Done when**
- [x] Vansh approves the mockups of M11 and M13 to M19. Confirmed in chat 2026-12-27. This covers the look; the open questions in M16, M18 and M19 still need an answer. Screens not drawn yet need their own approval.
- [ ] Each built screen is compared with its mockup at 390 and 360 wide, and at 200% text.

## S1 · The menu

The tab bar stays as it is: Overview, Leads, Inbox, Tasks (M0d: four at most). The menu button in `tab-header.tsx` (three lines, as on the web, M24 S4) opens the existing screen `more.tsx`, which becomes the **Menu**.

Top to bottom:

1. The account card (email, role), as today.
2. The project chip, when the person can choose a project.
3. The groups below, as rows: icon, name, chevron. At least 48 pt high.
4. Notifications, Privacy policy, version, "Powered by SHARKX", Sign out, as today.

| Group | Rows for staff | Rows for a client user |
|---|---|---|
| Workspace | Contacts, Pipeline, Reports | Reports |
| Setup | Integrations, Client users, Settings | Connectors, Settings (M24 S4), Support (M11) |
| Agency | Client projects, Connections, Support tickets (M11) | None |
| Admin (super admin only) | Team, Audit log | None |

- **Client users** (2026-12-29) is a Menu row after Integrations, for staff (`clientuser.manage`, per client project); until then it was a row of Settings (M17 S1).
- Names come from the web's `shell.json` (`nav`, `navClient`, `group`). A client user reads "Connectors", as on the web.
- Use one route table, like `web/src/lib/nav/routes.ts`: each row has its action, and `can()` decides. Hide a row the person may not open. Never show it disabled.
- Add a row only when its screen is built. No "Coming soon" rows.
- A group with no rows is not shown.
- Workspace and Setup screens follow the chosen client project and show its name under the title. Agency and Admin screens do not.
- With no client project yet, Workspace and Setup are hidden, except Settings, which everyone has (M24 S4: theme of the phone).
- Icons are the web's for the same meaning (M24 S4).

**Done when**
- [ ] A client user, a manager and the super admin each see exactly their rows.
- [x] Opening a screen by link without permission shows the app's not-found screen, not an empty page. (Checked in a browser build with Contacts as a client user.)
- [x] Changing the project in the Menu changes it on every tab and screen. (Checked in a browser build 2026-12-27; still to do on a phone.)

## S2 · Rules for every screen in M14 to M19

**Api**
- Each phone route is a twin of a web route: `/m/v1` + the web path, `channel: 'mobile'`, the same service, action, schemas and `audit`. No new business logic in `modules/mobile`.
- Import a service only through its module's `index.ts`. Export it there if it is missing, and tell that module's owner first.
- Add every route to the parity and route-coverage tests. Test each one as super admin, manager, a client user of that project and a client user of another.
- Existing limits stay: they count per person, so web and phone share them.

**Data**
- Nothing about a lead, contact or report is kept on the phone (M0 decision 5). Lists live in memory and are cleared on sign-out and on a change of project. M18 has the one exception, for a file being shared.
- No names, phones, emails, keys or file names in logs, crash reports or push.

**Screens**
- Every screen has loading, empty, error with retry, and offline states, from the existing components. Offline, buttons that save are disabled with a reason.
- Web tables become cards. Dropdowns become bottom sheets. Nothing depends on hover or on dragging alone.
- One Spectrum primary button per screen. Icons are SVG, never emoji.
- Long forms are pushed screens, not sheets. Save stays visible above the keyboard.
- Leaving a form with unsaved changes asks "Leave without saving your changes?", also for the iOS swipe and Android Back.
- Disable a save button while it is saving. Never retry a write automatically.
- Anything that deletes opens a sheet that says what is removed and what stays, in the web's words, with Cancel first.
- After a write, refresh every list that shows the changed thing.
- 403 shows "You do not have access". 404 goes back to the list with a toast. The app already reloads the project options on a 404 (M10 S8).

**Words and access**
- Use the web's strings with the same keys, in `app/messages/en/<module>.json`. Change "click" and "drag" to "tap".
- `start` and `end`, never left and right. Colours from the theme. Screen reader labels on every control. Text at 200% must not cut anything off.
- Tablets and open foldables follow M9: cards in two columns, sheets as centred dialogs, forms at the reading width.

## New packages (each needs Vansh's approval before it is added)

| Package | For | Without it |
|---|---|---|
| `expo-web-browser` | M16 S2: platform sign-in. **Approved by Vansh 2026-12-28, for this only** | Connecting stays on the web |
| `expo-document-picker` | M18 S3: choosing a lead file | Import stays on the web |
| `expo-file-system`, `expo-sharing` | M18 S2: sharing an export | Export stays on the web |

Pipeline, contacts, reports, settings, client projects, team and audit log need no new package.

## What still stays on the web

- Connecting a WhatsApp number by QR code, and saving a report as PDF (reasons in M16 and M18).
- Automation: hidden on the web today, so the app does not show it either (M17).
- Outside this request, and still as M0 and M10 say: adding and editing tasks, deleting a chat, and sending a file in a chat (M24 S8 brought the full lead edit form and deleting a lead to the phone).

## Tests

- Unit: the route table against `can()` for the three roles; rows per role; no project.
- Maestro: open the Menu as a client user and as staff, and open one screen from each group.
- `pnpm verify` and `pnpm bundle` pass in `app/`.
- By hand on one iPhone and one Android phone, with a screen reader and the largest text.

## Release notes

- Deploy the api before the app version that needs its new routes. M16 S2 also changes the web callback: deploy api, then web, then the app.
- An old app version keeps working: these specs only add routes.
- Mobile is outside the SOW (M0 decision 1). Agree the larger scope with SHARKX in writing.
- Update the store description and privacy answers when M16 and M18 ship.
