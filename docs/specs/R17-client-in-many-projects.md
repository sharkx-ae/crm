# R17 · One client user in several client projects

Owner: to confirm. Touches Access and the database (Alex) and the shell and Client users screen (John) · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id) · PRD: changes "one client per user" in the roles table

**Requested on 2026-12-25.** Decided the same day: Disable applies to all of a person's projects. Status: built and reviewed.

## Goal

The same email can be a client user in several client projects. The person signs in once and switches between their projects from the dropdown in the header.

No new screen: no project picker after sign-in and no combined dashboard. Every page still shows one project at a time.

## Today

- `project_members_one_project` allows one project per user, and `inviteUserTx` answers `CONFLICT` for an email that already has an account.
- The database rule behind every client read, `app_client_project()`, returns one project. If only the constraint were dropped, it would return an arbitrary one of the person's projects and the others would look empty.
- Already fine: the session carries `projectIds` as a list, `can()` checks the project against that list, and `GET /projects/options` returns every project in it.

## S1 · Database: a client sees all of its own projects

One migration (next free number after `git pull --rebase`):

1. Drop `project_members_one_project`. Keep `project_members_pair` and add an index on `user_id`.
2. Add `app_client_projects()`, returning a set of project ids (`STABLE`, security invoker, same conditions as today).
3. Replace `app_secure_tenant_table` so the client condition is `<key> IN (SELECT app_client_projects())`.
4. Run it again for every table a client can read or write, with the same access and filter as now:

| Access | Tables |
|---|---|
| read | `projects` (key `id`), `contacts`, `qualification_settings`, `wa_conversations`, `wa_messages`, `wa_media`, `change_feed` (kinds from `0027`) |
| write | `leads`, `lead_forms`, `integrations`, `wa_numbers`, and with `user_id = app_user_id()`: `notifications`, `wa_conversation_reads`, `wa_conversation_stars` |

5. Recreate the `audit_insert` policy, which also uses the old function. Then drop `app_client_project()`.

The generator grants table rights again each time it runs. Do not run it for `none` tables: that would give `app_user` back its access to `integration_tokens`. Check later migrations for any other `REVOKE`.

**Query rule:** the database now lets a client's query see all of their projects, so every client query on project data must also filter by the `projectId` of the request. The inbox, leads, reports and WhatsApp queries read for this spec already do. Two are meant to span projects: the project list and the `/events` feed.

**Done when**
- [x] A client in A and B reads A and B, and gets nothing from C.
- [x] With A open, no list, count, report, chat or bell item from B appears. A lead or chat id of B requested under A is 404.
- [x] A client in one project sees exactly what they saw before.

## S2 · Invite an email that already has an account

Same form and route (`POST /users/invite`), and the same rule in Add client with a first user.

| The email belongs to | Result |
|---|---|
| nobody | new user and invite link, as today |
| an active client user of another project | added at once; password and name unchanged; email "You now have access to {project}" with a sign-in link |
| an invited client user of another project | added; a fresh invite link is sent and the earlier one stops working. Accepting it opens all their projects |
| an invited client user of this project | link sent again, as today |
| an active client user of this project | `CONFLICT` |
| a disabled user, a manager or the super admin | `CONFLICT` |

- The name typed in the form is ignored for an existing account.
- Take `lockInvite` before reading the user's status, so accepting an invite at the same moment is safe.
- Audit: one `user.invited` row on the project, with `meta.existing: true` for an existing account.
- The toast says "{name} now has access" when the returned user is active, otherwise "Invite sent".
- Add client answers `firstUserStatus`, so its toast says "{email} now has access" for an existing active client.
- The invite screen names the project added last and the person who added it. `resendInvite` does the same.

**Done when**
- [x] Inviting an active client of A to B gives them B without a new password, and one email is sent after the commit.
- [x] Every row of the table above has a test.

## S3 · Switch project from the header

- One project: the fixed block, exactly as today.
- Two or more: the existing `ProjectSwitcher` dropdown, listing only the person's own projects with the current one marked. Hide "All client projects", its separator and "New client project" for the client role.
- Choosing a project opens `/p/<id>/overview`, as it does for staff.
- After sign-in the person lands on the project they were added to first. Order `projectIds` by `project_members.created_at`, then `project_id`, both at sign-in and in session resolution, so this never changes between requests.
- `ClientBlock` must show the project in the URL, not `options[0]`.
- The bell shows the open project only, as today.
- Access is read on every request, so a project added or removed appears or disappears on the next page load without signing in again.
- Check 360 px, keyboard use and RTL. Follow the brand skill.

**Done when**
- [x] A client in A and B switches both ways from the header, and the URL, menu, data and bell follow.
- [x] A client with one project sees no dropdown.
- [x] A client never sees a project they are not in, or a link to `/clients`.

## S4 · Remove, disable and delete

Today, deleting a client user deletes the whole account, and deleting a project deletes its people. Both would wrongly lock someone out of their other projects.

| Action | New behaviour |
|---|---|
| Delete a client user, who has other projects | Removed from this project only. The account, password and sessions stay |
| Delete a client user, last project | The account is deleted, as today |
| Delete a project | People with another project keep their account; the rest are deleted, as today |
| Disable or Enable | Applies to the whole account, so to every project, as today. The dialog says so. The audit row is on the project it was done from |

When someone is removed from one project but keeps the account, the same transaction clears what the deleted account used to clear, for that project only:

- `leads.owner_id` and `tasks.assignee_id` become unassigned
- their `notifications`, `wa_conversation_reads` and `wa_conversation_stars` rows are deleted

Lock the user row before counting their projects, so two removals at once cannot leave an account with no project. Audit: new action `user.removed_from_project`; deleting the account keeps `user.deleted`.

**Contract (additive):** `userSummary.otherProjects`, a number with default 0, filled by `GET /users?kind=client`. The screen uses it to choose the wording:

- Remove: "{name} loses access to this project. They keep their other projects."
- Disable: "They will not be able to sign in to any of their projects. Their history stays."

**Done when**
- [x] Removing a person from A leaves B working, with no new sign-in.
- [x] Their leads and tasks in A are unassigned; those in B are untouched.
- [x] Deleting project A does not delete a person who is also in B.

## Tests

- `api/tests/rls`: isolation with a client in two projects and a third foreign project, for every table in S1; `structure.test.ts` updated.
- Integration: the S2 table, the S4 table, stable `projectIds` order, and an open project's lists with data in both.
- Web: switcher with one and several projects, landing path, dialog wording.
- One Playwright path: a client in two projects signs in and switches both ways (stubbed). That leads, chats, reports and the bell differ per project is tested against the real api in `users.test.ts`.

## Release notes

- Deploy api (with the migration) before web. Existing users need no backfill.
- After someone is in two projects, `project_members_one_project` cannot be put back without removing memberships. Roll back the code, not the constraint.
- Mobile (`app-changes`): the session shape does not change, but its project switching for a client with several projects must be checked before release. That branch also has its own `0027` migration (see R16).
- Update with the build: CONTRACTS (`project_members` row), PRD roles table, ARCHITECTURE §4, and the comments in `contracts/session.ts` and `lib/tenant/schema.ts`.

## Out of scope

A picker screen, a dashboard across projects, one bell for all projects, remembering the last project opened, disabling someone in one project only, different roles per project, and a manager who is also a client user.
