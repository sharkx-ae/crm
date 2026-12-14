# R6 · Client projects: a project can be created without a client user

Owner: B (John) · full stack (web + api + tests; no schema change) · Release: none (an **Extra**, asked for by the owner on 2026-12-14) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

The product decision is locked below. This spec does not change who may create a project.

## Goal

The super admin creates a **client project** the same way as today (name, city, industry, optional website), and adding a client user to it is optional. A project with no client user is a normal, working project that staff can run, and a client user can be invited to it at any time.

## Today

- The tenant is the `projects` table. Routes use `projectId`, the actions are `project.create` and `project.update`. "Client" is mostly the word the screens use for that tenant. No schema change is needed.
- **Add client** is `web/src/components/clients/add-client.tsx`. Fields: name, city, industry, first user's email, website (optional). `POST /projects` creates the project, the default pipeline, the qualification settings, the default conversion mappings and the first invite in **one transaction** (`api/src/modules/projects/create.ts`). The first user's email is required (`createProjectRequest.firstUser` in `api/src/contracts/projects.ts`), and the Create button is disabled until it contains `@`.
- The route declares `audit: { count: 2 }` (`project.created` + `user.invited`). `defineRoute` asserts that exact number in tests and staging (`api/src/lib/http/route.ts`, `sharkxAssertAudit`).
- Staff already hold `lead.mark` (super admin and manager), so a project with no client user can have its leads marked, assigned and exported by staff. No permission changes.
- A client user is invited later from Settings → Client users (`clientuser.manage`, staff). That screen already exists and is the path for "add a client to a project afterwards".

## Locked decisions

| # | Decision |
|---|---|
| D1 | The word **"Client project"** replaces "client" wherever the screens mean the tenant (the workspace, its leads, its settings). |
| D2 | **"Client"** stays for the people who sign in: the `client` role, "Client users", "client marked", the client dashboard. Those strings do not change. |
| D3 | The first client user is **optional** on create. With an email it behaves exactly as today. Without one, only the project is created. |
| D4 | Creating a project stays super admin only (`project.create`). Managers do not gain it. |
| D5 | A project with no client user shows a plain hint on Settings → Client users, next to the existing invite form. |
| D6 | The **Create project** button stays the one Spectrum primary on the Clients home. Its ready rule is name, city and industry. |
| D7 | Database tables, route paths, action names, the `projectId` parameter, audit action names and everything the platforms see (cookie names, `forms.js`, `CRM_NAME`, platform consoles, redirect and webhook URLs) are unchanged (R3 §2). |
| D8 | The privacy and terms text (`legal.json`) is not touched. |

## Sub-features

| # | Sub-feature | Est. |
|---|---|---|
| S1 | Optional first client user | 0.5 d |
| S2 | "Client projects" wording | 0.5 d |

S1's contract commit and its route-audit change land before S1's code. S2 is strings only and can follow.

## Shared by all sub-features

- **Tables:** `projects` (insert, as today). No new column, no migration.
- **Permissions:** no new action. `project.create` (super admin), `clientuser.manage` (staff), both unchanged.
- **Audit:** `project.created` unchanged, meta `{ city }`. `user.invited` is written only when an invite is made. Nothing new in `knownAuditActions`.
- **Email:** the first-user invite template is unchanged and is sent only when a first user is given.
- **Strings:** `web/messages/en/*.json` only. Logical properties only. Role utilities and the palette; no hex in components.
- **Files:** listed under each sub-feature. Do not edit `web/src/contracts` by hand. After the contracts commit, run `node scripts/sync-contracts.mjs`.

## S1 · Optional first client user

**Person story:** As a super admin I can create a client project without naming a client user, so I can set the project up and connect its sources first, and invite the client when they are ready.

**Screens:**

- The Add modal (`web/src/components/clients/add-client.tsx`) keeps the email field but marks it optional: label "First client user's email (optional)". The hint says "Leave empty to create the project now and invite a client user later in Settings."
- The Create button's ready rule becomes name, industry and city. A non-empty email must still contain `@`, otherwise the button stays disabled and the field shows the existing invalid state. An empty or whitespace-only email counts as "none".
- The request sends `firstUser` only when the email is non-empty. The success toast shows the existing "created, invite sent to {email}" text when an invite was made, and a plain "{name} created" when not. After success the project opens on its Overview, as today.
- Settings → Client users (`web/src/app/[locale]/(app)/p/[projectId]/settings/client-users/page.tsx`): when the project has no client user (active or invited), show above the list "No client user yet. Invite one so this project's client can sign in." The invite form on that page is unchanged and is the way to add the first user later. Once any client user exists the hint is gone.

**Contract (one additive `contracts:` commit, tell Alex before pushing):** in `api/src/contracts/projects.ts`, `createProjectRequest.firstUser` becomes `.optional()`. The inner shape (`{ email, name? }`) is unchanged, so every existing caller stays valid. Append the same line to `docs/specs/CONTRACTS.md` change log.

**Route audit (the one edit outside `modules/projects`, tell Alex):** `POST /projects` can now write one audit row or two, and `defineRoute` asserts one exact number. Extend `AuditDeclaration` in `api/src/lib/http/route.ts` additively with `{ counts: number[] }` (a set of allowed totals, at least two distinct whole numbers, each at least 1). `expectedAuditRows` and the assertion accept it. Existing declarations are untouched. `POST /projects` declares `audit: { counts: [1, 2] }`. Add a unit test for the new form beside the existing ones.

**Service** (`api/src/modules/projects/create.ts`, `createProject`):

1. `can(session, 'project.create')` check stays first.
2. When `input.firstUser` is absent: skip `chargeInviteLimits`, skip `inviteUserTx`, and `deliver` stays the no-op. The transaction still creates the project, the six default stages, the qualification settings, the default mappings and the `project.created` audit row, and nothing else.
3. When `input.firstUser` is present: behaviour is exactly as today (limits charged before the transaction, invite inside it, email after commit, delivery failure reported not thrown).
4. The `email` unique conflict path (`users_email_unique`) can only occur when an invite is made; the name conflict path is unchanged.
5. The website icon read after commit is unchanged.
6. Update the comments on `createProject` and the route (no longer "project.created + user.invited" always).

**Errors:** unchanged. `CONFLICT` 409 `details.field` `name` or `email`, `VALIDATION` 422 for a bad website or email shape, `FORBIDDEN` 403 for a manager. An empty `firstUser` object (`{}`) or one with a bad email is still `VALIDATION` 422; only an absent key means "no invite".

**Done when:** a super admin creates a project with no email and lands on its Overview; the project has the default pipeline and qualification settings, exactly one `project.created` audit row, no `user.invited` row, no user and no email sent; the same project later accepts an invite from Settings → Client users and that person signs in to it; creating with an email still produces the project, the invite and two audit rows; a manager still gets 403 on create; a name already in use is still refused.

**Tests:** extend `api/src/modules/projects/workspace.test.ts`: create without `firstUser` (one audit row, no user, no `project_members` row, no email queued, stages and settings present), create with `firstUser` (unchanged assertions), `firstUser: {}` is 422, and an invite to the no-user project afterwards succeeds. A unit test for `{ counts }` in the route tests. A web test for the Add modal: Create is enabled without an email, disabled with `abc`, and the request omits `firstUser` when the field is empty.

## S2 · "Client projects" wording

**Person story:** As a super admin or manager I see "client projects" wherever the screen means the workspace, and "client" only where it means a person.

**Rule for every string:** if it names the tenant (the thing you create, open, switch to, delete), it becomes "client project". If it names a signed-in person, it is unchanged.

| Place | Today | After |
|---|---|---|
| Nav item and Clients home title (`shell.json` `nav.clients`, `projects.json`) | Clients | Client projects |
| Search placeholder | Find a client | Find a client project |
| Table column heading | Client | Client project |
| Empty state | No clients yet / Add your first client to start. | No client projects yet / Create your first client project to start. |
| Add button, modal title, submit | Add client / Add a client / Create client | New client project / New client project / Create project |
| Modal description | "Creates an isolated workspace with the default pipeline and invites the first client user." | "Creates an isolated workspace with the default pipeline. Optionally invites the first client user." |
| Switcher (`shell.json`: `allClients`, `noClients`) | All clients / No clients yet | All client projects / No client projects yet |
| Delete dialog (R5) | Delete {name}? / Delete client / "This client, its leads…" | "Delete {name}?" unchanged, button "Delete project", "This client project, its leads…", and the closing "its client users" stays |
| Details and website forms, conflicts | "Another client already has this name" and similar | "Another client project already has this name" |
| Audit screen labels (`audit.json`, 8 matches) | "client" for the tenant | "client project" for the tenant; client user, client marked unchanged |
| Integrations, leads, reports, pipeline, tasks, contacts, conversion, qualification, team | each "client" that means the tenant | "client project" or just "project" where the sentence already says it |

Work through every "client" match in `web/messages/en/*.json` except `legal.json` (about 148 matches across 13 files; about 77 are outside `legal.json`). For each, decide tenant or person by the rule above. Keep the keys; change only values. Where "client project" makes a sentence clumsy, "this project" is allowed. Do not rename keys, do not touch AR/FR files, and do not change any string that platforms or customers see outside the portal (WhatsApp templates, the `forms.js` snippet, email subjects sent to a client user).

Add one test: a script-style check that no tenant-meaning string in the table above still reads "Add client" or "Clients" for the nav (a small assertion on the loaded `en` messages for the keys listed in the table). Do not build a general "client" linter.

**Done when:** the nav, Clients home, Add modal, switcher, delete dialog, audit screen and settings forms say "client project" for the tenant and "client user" or "client" for the person; `legal.json` is byte-for-byte unchanged; no key was renamed; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass in `web`.

**Tests:** the key assertion above, plus the existing web tests updated where they matched the old strings (add-client, clients home, switcher, delete dialog).

## Dependencies

F2b (Add client, Clients home), R5 (website field, delete dialog) and F10a (client users and the Client users settings page). R5 is edited in the working tree and is not yet merged; if it is still open when this is built, S2 picks up whatever strings R5 has, and the delete-dialog row of the S2 table applies once R5 lands.

## Out of scope

- Renaming database tables, columns, route paths, action names, the `client` role, or `projectId`.
- Letting a manager create a project.
- Renaming "client user", "client marked" or the client dashboard.
- Arabic and French strings (batch at the freeze).
- Mobile code: M0 and M0d carry the same wording rule (see their R6 alignment notes); the mobile app is not built yet, so nothing there changes now.
- Changing `legal.json`, platform-facing names, or any outbound message content.
- Converting existing projects, or backfilling users. Existing projects are unchanged.
- A "no client yet" badge on the Clients home or any new filter or report.
