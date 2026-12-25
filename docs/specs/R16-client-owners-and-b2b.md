# R16 · Client users own leads and tasks; B2B and B2C clients

Owner: B (John) · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id and do not run `track.js`) · PRD: changes [F4](../PRD.md#f4), F8, F10 and F12

**Requested by the SHARKX admin on 2026-12-25.** Decisions by the owner the same day: client users get full access to owners and tasks (D1), managers can no longer be owners (D2), existing unassigned leads and tasks stay as they are (D3).

## Goal

The client's own people own its leads and tasks, and a client that sells to companies sees one contact per company.

## S1 · Client users are the owners

**Who can own a lead or a task:** the client's own **active** users. Never a manager or the super admin, never an invited or disabled user, never another client's user (422).

| A new lead or task when the client has | Owner |
|---|---|
| exactly one active user | that user |
| several active users, or none | unassigned |

- New leads: every source, through `ingestLead`. A test lead never gets an owner. The Automation switch (now "Assign new leads", still `projects.round_robin`) turns this off.
- New tasks: the form preselects the only user. `POST /projects/:id/tasks` without `assigneeId` gives the task to the only user; `null` means nobody, on purpose.
- Rules: "Assign the only client user" follows the same table and leaves an owned lead alone. "Create task" gives the task to the lead's owner when that is an active client user, otherwise follows the table.
- The round-robin between managers is gone. `projects.assign_cursor` stays in the database, unused.
- A lead or task a manager already has keeps the manager until someone changes it. There is no backfill.

**What a client user can now do in its own client:** see the owner of a lead and filter by it, assign leads, open Tasks (after WhatsApp in the menu), and create, edit, reassign and finish tasks, also from the lead. Task reminders, no-reply alerts and rule notifications reach the client user who owns the item (bell and email). Notes, timeline, stages, pipeline and contacts stay SHARKX only.

**How access works:** `lead.assign` and `task.manage` are open to the client role. A client's database role still cannot read `tasks`, `lead_events` or teammates' `users` rows. The service checks the action and the membership, then runs in `withProject()` (`modules/leads/access.ts`), a system transaction scoped to that one project. `change_feed` lets a client read `task` rows of its own project.

**Done when**
- [x] One active user: new leads and tasks are theirs. Several or none: unassigned.
- [x] Only an active user of that client can be chosen, by staff or by the client.
- [x] A client user works with owners and tasks of its own client only; another client is 404.
- [x] Every assignment and task change is audited with the real actor.

## S2 · B2B and B2C clients

- `projects.business_type` is `b2c` (default, and every existing client) or `b2b`. Chosen in Add client; staff change it in Settings → Client type (`PATCH /projects/:id/business-type`, `project.update`, one `project.updated` audit row).
- B2B: people whose emails share the domain after the "@" are **one row in Contacts**, named by the domain, with how many people it holds. The profile lists the people and shows the leads, chats, notes and marks of all of them. Delete works on one person, never on the company.
- Never grouped: public mail providers (Gmail, Outlook, Hotmail, Yahoo, iCloud and the others in `modules/contacts/company.ts`), contacts without an email, and test leads. `sales.abc.com` and `abc.com` are two companies.
- Search finds a company by any of its people. The status filter reads the company's latest lead.
- **Display only.** Contacts, leads and chats are never merged, so changing back to B2C separates everyone at once. Leads, Inbox and Pipeline do not change.

**Done when**
- [x] Two people at one company domain are one contact for a B2B client and two for a B2C client.
- [x] Public mail providers are never grouped.
- [x] The type is chosen at creation and can be changed later in Settings.

## Database

Migration `0027_client_owners_and_business_type`: the `business_type` column with its check, and the `change_feed` policy with `task`.

## Release notes

- **Deploy api and web together:** the web's client lead row is strict and needs the owner fields.
- The mobile branch `app-changes` has its own `0027_public_monster_badoon`. Whoever merges second regenerates theirs as `0028`. The app's strict client lead row must accept `ownerId`, `ownerName`, and `owners`, `tasks` and `assignees` on the detail.

## Out of scope

Merging contacts, grouping by phone or company name, a list of extra public domains in Settings, moving existing leads to client users.
