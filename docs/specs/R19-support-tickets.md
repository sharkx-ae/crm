# R19 · Support tickets (web, api and database)

Owner: to confirm · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id) · PRD: not in the PRD, an Extra

**Requested on 2026-12-26.** Status: S1 to S3 built on 2026-12-26 with D1 to D5 as proposed; S4 not built (D6 not approved). The phone app is its own spec, [M11](M11-mobile-support-tickets.md), and is built after this one.

## Goal

A client user can raise a support ticket with SHARKX from the portal. The super admin and managers see every ticket in one list and mark it Open, In progress or Resolved. The client sees the status and is told when it changes.

## Decisions to confirm

Each has a proposed answer. The spec is written with these answers.

| # | Question | Proposed |
|---|---|---|
| D1 | Which statuses? | **Open** (new), **In progress**, **Resolved**. Staff can move a ticket between any two, so a ticket marked by mistake can go back |
| D2 | Who can raise a ticket? | Client users only. Staff do not raise one for a client |
| D3 | Which tickets does a client user see? | All tickets of their client project, including those raised by colleagues, as with leads |
| D4 | Who is emailed about a new ticket? | Every active manager and the super admin, plus the bell. There is no assignment, so nobody else would know it is theirs |
| D5 | When is the client told? | The person who raised it gets a bell on every status change, and an email when it is resolved |
| D6 | Can people write back on a ticket? | Not in S1 to S3. **Recommended as S4**, below: without it, a question to the client has to go by WhatsApp or phone, outside the ticket. Build S4 only if approved |

## Sub-features

| # | Sub-feature |
|---|---|
| S1 | Raise a ticket and see your project's tickets (client) |
| S2 | See all tickets and mark them (staff) |
| S3 | Bell and email |
| S4 | Replies (optional, D6) |

## Shared by all sub-features

### Permissions

Three new actions in `actionRoles`:

| Action | Super admin | Manager | Client (own projects) |
|---|---|---|---|
| `ticket.read` | ✓ | ✓ | ✓ |
| `ticket.create` | | | ✓ |
| `ticket.manage` (change status) | ✓ | ✓ | |

`ticket.create` is the first action only a client has. Check `session.test.ts` and anything in web that assumes staff can do whatever a client can.

### Database

One migration, next free number after `git pull --rebase` (0030 today).

- Enum `ticket_status`: `open`, `in_progress`, `resolved`.
- `notification_kind` gains `ticket_new` and `ticket_status`. Do not use the new values inside the same migration.
- Table `support_tickets`:

| Column | Notes |
|---|---|
| `id`, `project_id`, `created_at` | As every tenant table; deleted with the project |
| `created_by` | User, null when the account is deleted. The ticket stays and shows "Former user" |
| `client_request_id` | uuid, unique with `project_id` and `created_by`: a double click or a retry returns the first ticket |
| `subject` | 3 to 120 characters |
| `message` | 1 to 4,000 characters, plain text |
| `status` | Default `open` |
| `status_changed_at`, `status_changed_by` | Null until the first change |

- Indexes: `(project_id, status, created_at desc)` and `(status, created_at desc)`.
- `app_secure_tenant_table('support_tickets', 'none')`. A client's database role gets no direct access. As with tasks (R16), the service checks the action and the membership, then runs in the project-scoped transaction of `withProject()`. This is what stops a client from changing a status, so do not use `write`.
- Add the table to the registry map in `tests/rls/structure.test.ts`.

`withProject()` lives in `modules/leads/access.ts`. Use it through that module's `index.ts`; do not copy it.

### Contract

New `api/src/contracts/tickets.ts`, additive, in its own `contracts:` commit. Then run `node scripts/sync-contracts.mjs`.

- `ticketStatus`: the three values. The database enum reads it from here.
- `ticketRow`: `id`, `projectId`, `projectName`, `subject`, `status`, `createdByName` (or null), `createdAt`, `statusChangedAt` (or null).
- `ticketsPage`: `rows`, `total` and `counts` per status. `ticketsQuery`: `projectId?`, `status?`, `page`, `limit`.
- `ticketDetail`, by view: both have the row and `message`. Only `view: 'staff'` has `statusChangedByName`. The client view is a strict object without it.
- `createTicketRequest`: `projectId`, `clientRequestId`, `subject`, `message`. `setTicketStatusRequest`: `projectId`, `status`.
- `notificationKind` += `ticket_new`, `ticket_status`. `clientNotificationKinds` += `ticket_status` only.
- `emailTemplate` += `ticket_new`, `ticket_resolved`.
- `knownAuditActions` += `ticket.created`, `ticket.status_changed`.

### Api routes

New module `api/src/modules/tickets` (`schema.ts`, `service.ts`, `routes.ts`, `index.ts`).

| Route | Action | Notes |
|---|---|---|
| `GET /tickets` | `ticket.read` | Without `projectId`: staff get every project. A client user must send one (403 without, 404 for another client's) |
| `GET /tickets/:id?projectId=` | `ticket.read` | 404 when the ticket is not in that project |
| `POST /tickets` | `ticket.create` | Returns the ticket |
| `POST /tickets/:id/status` | `ticket.manage` | Returns the ticket |

- **Every query filters by the request's `projectId`** when there is one (R17: a client user can be in several projects).
- Both POST routes declare `audit: 'none'`, like "mark chat as lead", because a repeated call changes nothing and writes no row. The first call writes exactly one row, and a test checks it.
- `ticket.created` has no meta. `ticket.status_changed` has `{ from, to }`. **Never the subject or message**, in audit, logs or error text.
- Change a status with the row locked. Setting the status it already has is a success that writes nothing and tells nobody.
- Clean `subject` and `message` the way lead notes are (`sanitizeNoteText`, to be exported from the leads `index.ts`), then trim and check the length again. Subject is a single line.
- Rate limit: new rule, 10 new tickets per hour per user. The message says when to try again. The count is taken in the ticket's own transaction, so a failed save or a repeat does not use it up.

## S1 · Raise a ticket and see your project's tickets

**Person story:** As a client user, I can tell SHARKX about a problem and see whether it is being handled.

**Screen:** `/p/<id>/support`, called **Support**, last in the client menu. Add the route key `support` to `routes.ts` and the nav, with an icon in the existing 1.5 stroke set.

- Tabs with counts: **Open**, **In progress**, **Resolved**, **All**. Opens on All. The tab and page are in the URL, as on other lists.
- Table: Subject, Status, Raised by, Raised. Newest first, 20 per page. Under 900 px it follows the other lists.
- **New ticket** is the view's one Spectrum button. It opens a modal with Subject and Message, both required, and **Send ticket**. After sending: the modal closes, the ticket is first in the list, toast "Ticket sent".
- If sending fails, the modal stays open with the text kept, and the retry uses the same `clientRequestId`.
- A row opens the ticket in a drawer (`?ticket=<id>`): subject, status, who raised it and when, when the status last changed, and the full message with its line breaks. It is read only for a client.
- Empty: "No support tickets yet" and "Tell us what is wrong and we will look into it."

**Status look**, always a dot or icon plus text, never colour alone: Open = Mist outline, In progress = Blue dot, Resolved = check icon.

**Done when**
- [x] A client user raises a ticket and sees it as Open, and a colleague in the same project sees it too.
- [x] A client user in projects A and B sees only A's tickets with A open. A ticket id of B requested under A is 404.
- [x] Sending twice with the same request id makes one ticket, one audit row and one set of alerts.
- [x] A client user cannot change a status from the screen or by calling the api, and the response never names the staff member.
- [x] HTML in a subject or message is shown as text.

## S2 · See all tickets and mark them

**Person story:** As a manager or super admin, I can see what clients need from one list and mark what has been handled.

**Screens**

- `/tickets`, called **Support tickets**, in the Agency group: tickets of every client project, with a Client project column and a client project filter. It opens on **Open**. Add the route key `tickets` (`perProject: false`, `ticket.read`, staff).
- `/p/<id>/support`, in the Workspace group: the S1 screen for that project, also opening on Open. No New ticket button for staff.
- Both use the same table and drawer components as S1.

**Marking:** the drawer has a status control with the three statuses. Choosing one saves at once, with the toast "Marked as resolved" (or the other status). If it fails, the old status comes back with an error toast. No confirmation step: any status can be undone. The drawer shows "Changed by {name}, {time}".

After a change the ticket moves to the right tab and the counts follow. Two managers changing one ticket at once: the last one wins and both changes are in the audit log.

**Done when**
- [x] A manager and the super admin see tickets of every client project, and can filter by project and status.
- [x] Marking works between any two statuses, writes one audit row with from and to, and the client sees it on the next load.
- [x] Marking a ticket with its current status writes and sends nothing.
- [x] Counts always match the rows of each tab, with and without the project filter.

## S3 · Bell and email

| Event | Bell | Email |
|---|---|---|
| New ticket | Every active manager and the super admin: "New support ticket" | The same people (`ticket_new`) |
| Status changed | Who raised it: "Your support ticket was updated" | Who raised it, only when it becomes Resolved (`ticket_resolved`) |

- The bell row is written with `notifyTx` in the same transaction as the change. Emails go to `email.send` after the commit, in the person's language, with a `singletonKey` that a retry cannot repeat. If the email cannot be queued, report the error; the ticket is still saved.
- **Check the person first.** `notifyTx` with `userIds` does not check membership. Tell the person who raised it only if they are active and still in that project (R17 S4).
- **Emails are paused (2026-12-27).** They are sent only when the api has `TICKET_EMAILS_ENABLED=true`; the default is off, and no screen shows or changes it. Bells always work. Tickets raised while it is off are not emailed later.
- Bell and email never contain the subject or message. The email has the client project name and a link to `/p/<id>/support?ticket=<ticket id>`.
- Bell rows are not links today, and this spec does not change that.
- An open ticket screen refreshes on the existing `notification` change (`useEventsRefresh`). No new change kind and no change to the feed's policy. A client colleague who did not raise the ticket has no bell for it, so they see the change on their next load.

**Done when**
- [x] A new ticket reaches every active manager and the super admin once, by bell and by email. Disabled staff get nothing.
- [x] Resolving a ticket sends one bell and one email. In progress and Open send a bell only.
- [x] Someone removed from the project, disabled or deleted is not told anything.
- [x] No bell, email subject, log line or audit row contains ticket text.

## S4 · Replies (optional: build only if D6 is approved)

Staff and client users can write on a ticket, oldest first, under the message.

- Table `support_ticket_replies` (`project_id`, `ticket_id` deleted with the ticket, `author_id` or null, `author_kind` user or client, `text`, `client_request_id`, `created_at`), `client_access` `none`.
- `POST /tickets/:id/replies`: new action `ticket.reply` (all roles), 1 to 4,000 characters, 30 per minute per user, audit `ticket.replied` with the reply id only.
- Everyone on the ticket reads every reply. There are no private staff notes. The client sees staff replies as "SHARKX", not a person's name.
- A client's reply to a Resolved ticket opens it again. A staff reply does not change the status.
- A staff reply tells the person who raised the ticket, by bell and email. A client's reply tells staff by bell only. This adds the kind `ticket_reply` for both.

**Done when**
- [ ] Both sides can write and read, and a client's reply on a Resolved ticket makes it Open, with an audit row for each change.
- [ ] A client's response never contains a staff member's name.

## Tests

- `api/tests/rls`: a client cannot read or write `support_tickets` directly; structure map updated.
- Integration: every "Done when" above, with a client in two projects, a client of a third one, both staff roles and a disabled manager.
- Contract: the client detail refuses `statusChangedByName`; the role table covers the three actions.
- Web: tabs in the URL, form errors and retry, status control rollback, both menus.
- One Playwright path: a client raises a ticket, a manager marks it Resolved, the client sees Resolved.
- By hand: 360 px, keyboard only, RTL, dark and light.

## Release notes

- Deploy api, with the migration, and the worker together, before or together with web. An old worker does not know the two new email templates.
- Strings in a new `messages/en/tickets.json`; English only while R2's single language stands.
- Update with the build: CONTRACTS (change line, action table, enums, table), PRD roles table, ARCHITECTURE §4, and the user guide if there is one for clients.
- The mobile branch has a `Record` of push titles for every notification kind. It stops compiling when it merges this contract until M11 S1 is done.

## Out of scope

Screenshots and other attachments, categories, priority, assigning a ticket to a manager, response-time targets, ticket numbers, search, export, editing or deleting a ticket, tickets by email or WhatsApp, a public help page, tickets raised without signing in, a help centre and a chatbot.
