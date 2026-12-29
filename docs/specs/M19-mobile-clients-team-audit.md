# M19 · Client projects, team and audit log in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [F2b](F2b-clients-projects.md), [R5](R5-client-website-and-delete.md), [R6](R6-client-projects.md), [F1e](F1e-audit-viewer.md) · Tracker: none

**Requested on 2026-12-27.** Status: S1 (without Delete), S2 and S3 built on `app-changes`; not run on a device. Report of S2 and S3: [M16 to M20](../reviews/M16-M20-report.md).

**Decided by Vansh on 2026-12-27: deleting a client project or a manager stays on the web.** The app has no Delete for either and the api has no phone route for it. The parts below that describe it are kept for a later version only. Confirmed again on 2026-12-28.

## Goal

Staff see all client projects and which ones need work. The super admin also creates and deletes projects, manages the managers, and reads who did what.

| | Super admin | Manager | Client user |
|---|---|---|---|
| See client projects, edit details | Yes | Yes | No |
| Create or delete a client project | Yes | No | No |
| Team | Yes | No | No |
| Audit log | Yes | No | No |

None of these screens follows the chosen client project.

## S1 · Client projects

| Route | Action |
|---|---|
| `GET /m/v1/projects?q=` | `agency.read` |
| `GET /m/v1/projects/:id/favicon` | `project.read` |
| `POST /m/v1/projects` | `project.create` |
| `PATCH /m/v1/projects/:id/details` | `project.update` |
| `GET /m/v1/projects/:id` | `project.read` |
| `DELETE /m/v1/projects/:id` | `project.delete` (**not built**, stays on the web) |

**The list, `/clients`** (Menu, Agency)
- No stat cards on the phone (M24 S3): the list starts with the search. The web keeps its four totals. "To fix" stays on each client's card and in Connections.
- Search "Find a client project".
- Card: icon or initials, name, "{city}, {industry}", leads in 7 days, 28 days and all time, and "{n} to fix" when a connection needs work.
- A tap selects the client project for the whole app and opens its Overview.
- A menu on the card: Edit details; Delete for the super admin.
- The icon is shown as on the web ([M24 S7](M24-mobile-ui-polish-theme-and-editing.md), which replaces the old rule "initials for SVG and ICO"): PNG, JPEG, GIF and WebP as they are; of an ICO the biggest PNG inside it; an SVG when it loads nothing from outside, has no script and is at most 100 kB. Anything else, and anything broken, shows the initials. It stands on a light square, in the list, the project picker, the Menu, the chip on the tabs and Connections.

**New client project** (super admin; pushed form, the primary button)
- Name, city (Dubai, Abu Dhabi, Morocco), industry, client type (B2C unless changed), website (optional, `https://`), first client user's email (optional).
- With an email, the message depends on `firstUserStatus`: "Invite sent to {email}" or "{email} now has access".
- A name or email already in use: the web's conflict text, beside the field the api names.
- There is no request id for this call. If the answer is lost, reload the list and look for the new name before offering Try again.
- Then open the new project's Overview.

**Edit details:** name, city and industry. The rest is in Settings (M17).

**Delete** (super admin; **not built**, stays on the web)
- The sheet uses the web's text: what is removed, what stays, that it cannot be undone.
- The person types the project's name before the button works. The web does not ask this; a phone is easier to tap by mistake. **This is new, see the question below.**
- Then reload the project options. If the deleted project was open, move to the first one left, or show "No client projects yet".

**Done when**
- [ ] Cards match the web for a manager and the super admin.
- [ ] Creating with and without an email works, and creating is never done twice on a weak connection.
- [x] A manager sees no New and no Delete, and the api answers 403.
- Not in this version: after a delete, nothing of that project stays on any tab.

## S2 · Team

Uses the user routes of M17 S1 with `kind=manager`, and two more:

| Route | Action |
|---|---|
| `DELETE /m/v1/users/:id` | `user.manage` (**not built**, stays on the web) |
| `POST /m/v1/users/:userId/tours/:tourId/reset` | `tour.reset` |

- `/team` (Menu, Admin): a card per manager with name, email, status and how long an invite still works.
- **Invite manager** is the primary button: full name and email.
- Menu: Resend invite, Disable or Enable, Reset tour, Delete.
- Disabling signs the person out everywhere. Deleting also makes their leads and tasks unassigned. Use the web's texts.
- The super admin is not in the list and cannot disable or delete themselves.
- Reset tour affects the web only; the app has no tour. Say "It will show the next time they sign in on the web."

**Done when**
- [ ] Every action shows the same result on the web, and a disabled manager is signed out of the app.
- [x] A manager has no Team row, and `kind=manager` answers 403.

## S3 · Audit log

**Route:** `GET /m/v1/audit` with `auditQuery`, action `audit.read`.

- `/audit` (Menu, Admin): one card per entry with what happened, who, the client project and the time. Newest first, 50 at a time as the person scrolls.
- Filters sheet: person, action, client project, from, to. The list of people is the managers, plus the client users of the chosen project.
- Times are in Asia/Dubai, or in the chosen client project's time zone. Say which one above the list.
- An action the app does not know shows a readable form of its code, as on the web (`actionLabel`).
- **`meta` stays off the screen.** The web removes it on its server before the page is sent, and the phone has no such step: the phone route must not send it. It answers with a shape without `meta`, built from `auditEntry.omit({ meta: true })`. This is the one route here that differs from its web twin on purpose, so name it in the parity test.
- Read only. No export: the web has none.

**Done when**
- [ ] The same filters give the same entries as the web, also around midnight.
- [x] A test proves the phone's answer has no `meta`.
- [x] A manager and a client user get 403.

## Tests

- Api: parity and coverage, every "No" in the table above as a 403.
- Unit: filter dates to instants in the right time zone, action names, icon types.
- Maestro: find a client project and open it; open the audit log and filter it.
- By hand: create and delete a test client project. Never delete a real one.

## Questions for Vansh

Both answered on 2026-12-27: Delete stays on the web.

1. **Should deleting a client project in the app ask for its name to be typed?** Recommended: yes. It removes every lead, chat and client user, and it cannot be undone.
2. **Should deleting a project or a manager be in the first version at all?** It is written here because you asked for these screens in full. Leaving Delete on the web would be safer and loses little.

## Out of scope

Charts on the client projects list, changing a manager's role, exporting the audit log, and changing one's own email or password.
