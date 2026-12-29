# M17 · Client project settings in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [R12](R12-settings-tab-ui.md), [F10a](F10a-client-workspace.md), [F10b](F10b-marking-settings.md), [F11a](F11a-outbox-meta-capi.md), [F11b](F11b-google-dm-mapping.md), [F8a](F8a-stages-kanban.md), [R16](R16-client-owners-and-b2b.md), [R17](R17-client-in-many-projects.md) · Tracker: none

**Requested on 2026-12-27.** Status: S1 to S5 built and reviewed on `app-changes` on 2026-12-28; not run on a device. Report: [M16 to M20](../reviews/M16-M20-report.md).

**Decided by Vansh on 2026-12-28:** deleting a client project or a manager stays on the web. Removing or deleting a **client user** (S1) is part of the app.

## Goal

Staff change how a client project works from the phone: who can sign in, what MQL and SQL mean, what is sent to Meta and Google, opening hours and pipeline stages.

**Since 2026-12-29:** Client users (S1) is a Menu row (Setup, after Integrations; M13), not a row of Settings. Settings has five project rows. The screen, its route `/settings/client-users` and its action are unchanged.

**Who:** the six screens are for super admin and managers. A client user's Settings (M24 S4) has no project rows, the six screens refuse them, also by link, and the api answers 403.

**`/settings`** (Menu, Setup) is for everyone, also with no client project (M24 S4):

| Group | Rows | Who |
|---|---|---|
| App | Theme: Light, Dark · Time zone of the client project (staff open Business hours from it) · Last updated | Everyone |
| {client project name} | The rows below except S1 (five) | Staff, with a client project |

The rows are the web's tabs, in the same order (S1 is opened from the Menu). Each opens its own pushed screen. Build them in any order.

| # | Row | Action |
|---|---|---|
| S1 | Client users | `clientuser.manage` |
| S2 | Lead qualification | `qualification.manage` |
| S3 | Conversion feedback | `conversion.manage` |
| S4 | Client type, Business hours (two rows) | `project.update` |
| S5 | Pipeline stages | `pipeline.manage` |

**Forms (S2, S3, S4):** Save appears only when something changed, with Discard beside it. After saving: "Changes saved". The api keeps the last save, so load fresh values each time a screen opens.

## S1 · Client users

| Route | Notes |
|---|---|
| `GET /m/v1/users?kind=client&projectId=` | `listUsersResponse` |
| `POST /m/v1/users/invite` | 20 an hour per person, 5 an hour per address |
| `POST /m/v1/users/:id/invite` | Send the invite again |
| `POST /m/v1/users/:id/status` | Disable or enable; send `projectId` |
| `DELETE /m/v1/projects/:projectId/client-users/:id` | Remove or delete |

M19 S2 uses the first four for managers.

- Card: name, email, status (Active, Invited, Disabled), and for an invite how long the link still works.
- **Invite client user** is the primary button: full name and email. If the person already has an account in another client project, they are added at once: "{name} now has access".
- A menu on each card: Resend invite (only for Invited), Disable or Enable, Delete.
- **Disable is for the whole account.** When `otherProjects` is above 0, the sheet says they lose all their projects.
- **Delete depends on `otherProjects`:** above 0 it removes them from this project only ("Remove from this project?"); at 0 it deletes the user ("Delete this user?"). Use the web's two texts.
- Resending makes the older link stop working. Say so after sending.

**Done when**
- [ ] Invite, resend, disable, enable and delete each show the same result on the web.
- [ ] Someone in two client projects who is removed from one can still open the other.
- [ ] A disabled person is signed out of the app and the web.

## S2 · Lead qualification

`GET` and `PUT /m/v1/projects/:projectId/qualification`

- Two text fields: what MQL means and what SQL means, up to 500 characters each, with a counter near the limit.
- The reasons for Not qualified: add and remove. 1 to 20 reasons, 60 characters each, no two the same (capitals ignored).
- The last reason cannot be removed: "Keep at least one reason."
- After saving, the Mark lead sheet shows the new definitions and reasons.

**Done when**
- [ ] The limits hold before the api is asked, and a new reason can be chosen at once in Leads.

## S3 · Conversion feedback

| Route | Notes |
|---|---|
| `GET /m/v1/projects/:projectId/conversion/mappings` | One row per lead status |
| `PUT /m/v1/projects/:projectId/conversion/mappings/:status` | Saves one status |
| `GET /m/v1/projects/:projectId/conversion-events?state&limit&cursor` | The log |

**What is sent:** one card per lead status with a Send switch, the Meta event and the Google conversion action ID. An empty field sends nothing to that platform.
- Meta event: up to 50 characters, letters, numbers, space and `_ . : -`. Google ID: digits only, up to 20.
- Save sends only the statuses that changed, one after the other. If one fails, say which, keep its values on screen and leave the others saved.

**Log:** chips by state (All, Pending, Retrying, Sent, Failed, Skipped). A card shows the lead, status, platform, state, attempts, when, and the reason in plain words from `conversion.error`. A tap opens the lead. 50 at a time, newest first.

The Meta dataset id and token have an api route but no screen on the web, so the app has none either.

**Done when**
- [ ] A changed event is used for the next lead that is marked, and its row appears in the log.
- [x] Every error code in the web's list has its text, and an unknown one reads "The platform refused it ({code})".

## S4 · Client type, business hours and website

| Route | Notes |
|---|---|
| `GET /m/v1/projects/:id` | `projectDetail` |
| `PATCH /m/v1/projects/:id/business-type` | B2B or B2C |
| `PATCH /m/v1/projects/:id/settings` | Time zone and hours together |
| `PATCH /m/v1/projects/:id/website` | The address; empty clears it |

**Client type:** two choices with the web's explanation. "Changing this only regroups the list. No contact or lead is merged or deleted." After saving, reload Contacts.

**Business hours**
- Time zone: a row that opens a list with search. Offer only names the api accepts.
- Seven days, each with an Open switch and two times. Use a sheet to pick hours and minutes; the app has no date picker package.
- Closing must be after opening: "Closing time must be after opening time." Show it on the day.
- "Copy to all weekdays".
- A changed time zone moves every time shown in the app, so reload the project before going back.

**Website** (above the hours on the same screen, as on the web, with its own Save): a full address that starts with `https://`, or empty. The server reads the icon once when it is saved: "Website saved. The icon is updated." or "Website saved. We could not read an icon, so the initials stay."

**Done when**
- [ ] Hours saved in the app read the same on the web, also for a phone in another time zone.

## S5 · Pipeline stages

| Route | Notes |
|---|---|
| `GET` and `POST /m/v1/projects/:projectId/stages` | List and add |
| `PUT /m/v1/projects/:projectId/stages/order` | All ids, in the new order |
| `PATCH` and `DELETE /m/v1/projects/:projectId/stages/:id` | Rename and delete |

- Each row: name, number of leads, a menu with Rename, Move up, Move down, Delete. No dragging in this version.
- 1 to 20 stages, names up to 40 characters. The api's reasons become text: `name_taken`, `stage_cap`, `last_stage`, `move_to_required`.
- Deleting a stage with leads asks where they go before the button is active. An empty one just asks.
- Moves are sent one at a time, each with the whole list. If the list changed meanwhile, the api refuses: reload it and say so.
- After any change, the Pipeline screen (M14) reloads.

**Done when**
- [ ] Add, rename, reorder and delete show on the web board, and no lead is lost when its stage is deleted.

## Automation

The web hides Automation today: its page sends people to the first settings tab. So the app has no row for it. If the web shows it again, add a row here with `GET` and `PATCH .../automation`, and `GET`, `POST` and `PATCH .../automation/rules`, and write its section first.

## Tests

- Api: parity and coverage for each route; 403 for a client user; 404 across client projects.
- Unit: which delete text is used, limits, hours check, one failed mapping of several.
- Maestro: invite a client user; rename a stage; change the hours of one day.
- By hand: every form with the keyboard open on the smallest supported phone.

## Out of scope

Automation, the Meta dataset, and the client project's name, city and industry (M19 S1).
