# R5 · Client website icon, and delete a client

Owner: B (John) · full stack (web + api + db + tests) · Release: none (an **Extra**, asked for by the owner on 2026-12-13) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

The product decision is locked below. This spec does not change who may create a client.

## Goal

A client can carry an optional website. The portal shows that site's icon in place of the coloured initials square. The super admin can delete any client, after a confirmation dialog, and that client's data and its client users are removed.

## Today

- **Add a client** is `web/src/components/clients/add-client.tsx`. Fields: name, city, industry, first user's email. Super admin only (`project.create`). `POST /projects` creates the client, the default pipeline and the first invite in one transaction (`api/src/modules/projects/create.ts`). A manager does not see the button and receives 403 on the route (F2b S2, R2).
- A manager invites a **person** onto a client that already exists (Settings → Client users: name and email). That form does not describe the business.
- Every client is drawn as a coloured square of initials by `Avatar` (`shape="square"`). The three places are the project switcher (the "S" next to the open client, and each row of the menu), the client user's fixed block, and the Clients home table. Circles (a person in the top bar, inbox, pipeline) stay initials.
- Nothing deletes a client. `projects.id` is the tenant key. Tenant tables reference it with `on delete cascade` (`api/src/db/schema/refs.ts`). `audit_log` has no foreign key, on purpose, so those rows outlive a project. `webhook_events.project_id` is also not a foreign key, and the payload can hold lead data. Client users live in `users` and are only linked by `project_members` (one client per user). Deleting the project drops the membership and leaves the user, their password and their sessions in place.

## Locked decisions

| # | Decision |
|---|---|
| D1 | The website belongs to the **client**, not to the invited person. The super admin types it on Add a client. Creating a client stays super admin only. Managers do not gain `project.create`. |
| D2 | A super admin or a manager can set, change or clear that website later, on the client's Business hours screen (`project.update`, already staff). That is how a manager attaches a site, and how a skipped or wrong site is fixed. |
| D3 | The icon replaces the client square only. Person circles are unchanged. No icon (no website, or the icon could not be read) keeps today's initials square. |
| D4 | The icon is fetched by the api from the site itself and stored here. The browser never calls the client's site. No Google or other icon service. |
| D5 | A bad website is rejected before the client is created. A website that is well formed but whose icon cannot be read still saves the client and the invite. The initials stay. |
| D6 | Delete is super admin only, a new action `project.delete`. One confirmation dialog, the existing `Modal`. It does not ask the person to type the name. |
| D7 | Delete removes the client and everything that belongs to it, including its client users, who are signed out. The audit log stays. No platform unsubscribe call is added (that work is R4, and it is not required here). |
| D8 | One Spectrum primary on the Clients home remains **Add client**. Delete, and both dialog buttons, are secondary. |

## Sub-features

| # | Sub-feature | Est. |
|---|---|---|
| S1 | Website and stored icon | 1 d |
| S2 | Delete a client | 1 d |

S1's contract commit lands before S1's code. S2's contract commit is its own `contracts:` commit and can follow S1. Tell Alex before each contracts commit and before the auth helper in S2.

## Shared by all sub-features

- **Tables:** `projects`. S2 also deletes rows in `webhook_events` and the client `users` of that project. Tenant tables, `project_members`, `integration_tokens`, sessions, trusted devices and auth tokens go by the foreign keys that already exist.
- **Permissions:** `project.create` (super admin, unchanged), `project.update` (staff, unchanged), new `project.delete` (super admin only).
- **Audit:** `project.created` unchanged, meta stays `{ city }`. A website save writes the existing `project.updated` with meta `{ website: true }` when a site is set and `{ website: false }` when it is cleared. Never the URL. S2 writes `project.deleted` before the row is removed, meta `{ name }` only.
- **Email:** the first-user invite is unchanged. Delete sends no email.
- **Strings:** `web/messages/en/projects.json` only. Logical properties only. Role utilities and the palette; no hex in components. The client square keeps radius 8 (the `rounded-lg` already on `Avatar`).
- **Files:** listed under each sub-feature. Do not edit `web/src/contracts` by hand. After the contracts commit, run `node scripts/sync-contracts.mjs`.

## S1 · Website and stored icon

**Person story:** As a super admin I can give a new client its website, and as a super admin or manager I can set it later, so the portal shows that client's icon instead of its initials.

**Screens:**

- Add a client gains one field under the email: label "Website", placeholder `https://client.ae`, not required. The hint says we use it to show the client's icon. The Create client button stays the only Spectrum primary. Empty is allowed. The button's ready rule is unchanged (name, industry, email).
- Business hours (`/p/<id>/settings/hours`) gains a separate small form above the hours: the current website, Save, and Clear. Staff only, which this page already is. Its Save is secondary, so the hours form keeps the page's one Spectrum primary. Clear is ghost. Saving hours does not send the website, and saving the website does not send the hours.
- `Avatar` gains an optional `src`. When `shape="square"` and `src` is set, the square shows that image (`object-contain`, padded 2px, letters hidden). The image is decorative (`alt=""`), because the name is always beside it. If the image fails to load, the initials square comes back. Circles ignore `src`.
- The switcher, the client block and the Clients home pass `src` only when the row says an icon exists. The address is the same-origin BFF path below, plus `?v=<faviconAt>` so a replaced icon is not served from cache.

**Contract (one additive `contracts:` commit):** in `api/src/contracts/projects.ts`,

- `createProjectRequest` gains `website: website.optional()`, where `website` is the check below.
- `projectDetail` gains `website: z.string().nullable()`.
- `projectOption` (and therefore the home row and the switcher) gains `hasFavicon: z.boolean()` and `faviconAt: z.string().datetime().nullable()`.
- New `updateProjectWebsiteRequest`: `{ projectId: uuid, website: website.nullable() }`. `null` or `""` clears it.
- New `projectFaviconResponse`: `{ mediaType: z.enum(['image/png','image/jpeg','image/gif','image/webp','image/x-icon']), bytes: z.string().min(1) }` (standard base64).

`website` accepts only an `https` URL, at most 200 characters, with a hostname that contains a dot, no user name, no password, and no IP address. The stored value is the origin only (`https://host`), host lowercased. `http`, a bare word, `localhost`, and any IP are `VALIDATION` 422.

In `api/src/contracts/session.ts`, no new action. Tell Alex before pushing. Append the same lines to `docs/specs/CONTRACTS.md`.

**DB (next migration, generated, not hand-edited):** `projects.website text null`, `projects.favicon bytea null`, `projects.favicon_type text null`, `projects.favicon_at timestamptz null`. Drizzle has no `bytea` helper in this repo: add a `customType` in the projects schema. List and detail queries name their columns and never select `favicon`.

**Routes:**

- `POST /projects` body gains optional `website`. Response stays `{ projectId }`. Audit count stays 2.
- `PATCH /projects/:id/website` (`access: session`, `project.update`, body `updateProjectWebsiteRequest`, `audit: one`). `body.projectId` must equal the path, else `NOT_FOUND`, same as settings.
- `GET /projects/:id/favicon` (`project.read`, no audit) → `projectFaviconResponse`. No row, or a row with no bytes: `NOT_FOUND`.
- Web BFF `GET /api/projects/[projectId]/favicon` (session cookie, same-origin, the browser never calls the api). It calls the api route, decodes the base64, and answers with those bytes, `content-type` from `mediaType`, and `cache-control: private, max-age=86400`. A 404 answers 404 with an empty body.

**Rules for the fetch** (`api/src/modules/projects/favicon.ts`):

1. Zod has already accepted the origin. This step runs only when a website is being set.
2. Resolve the hostname with `node:dns` (`all: true`). Refuse the save's icon (keep going to step 6 with no bytes) when any address is loopback, private, link-local, CGNAT (`100.64.0.0/10`), multicast, reserved, or an IPv4-mapped address of one of those. Refuse `*.localhost` and `*.local`.
3. Connect only to an address that passed step 2, with `node:https` (or `node:net` plus TLS). Do not call `fetch(url)` on the hostname after the check: a second lookup can point somewhere else. Send no cookie and no `Authorization`. User-Agent is `YAN-CRM`. Timeout 4 seconds per request. Read at most 256 KiB.
4. One redirect is allowed (301, 302, 303, 307, 308). The next URL must be `https` and must pass steps 2 and 3 again. A second redirect stops the fetch.
5. Read the HTML for `<link rel>` whose rel contains `icon`, take the first `href`, and resolve it against the final URL. Fetch that image with the same rules. If there is no usable link, or that fetch fails, request `https://<host>/favicon.ico` once.
6. Keep the image only when the type is one of png, jpeg, gif, webp, ico, the magic bytes match that type, and the body is at most 32 KiB. SVG, HTML and anything else are discarded. Store the bytes, the type and `favicon_at`. When nothing qualifies, store the website and leave the three icon columns null.
7. Create does this **after** the project transaction commits, and does not wait to answer `POST /projects`. The first paint of the new client can still show initials; the next load of the shell shows the icon if the read finished. A failure here does not roll back the client or the invite, and it is not an error response. Log a warning with the route and a reason only (no URL, no body).
8. The settings save **does** wait, with the same 4-second budget, so the toast can say the icon was saved or that the site was saved and the initials stay. Clearing sets `website`, `favicon`, `favicon_type` and `favicon_at` to null and does not call the network.
9. No retry loop and no scheduled refresh. Saving the website again is the retry.

**Errors:** `VALIDATION` 422 for a website that fails the shape check (the client is not created, and a settings save changes nothing). `NOT_FOUND` when the settings path and body disagree or the client is gone. `FORBIDDEN` for a role that lacks the action. A client user opening another client's icon route is `NOT_FOUND` (the route plugin already does this). An icon that cannot be fetched is not an error.

**Done when:** a client saved with `https://` a site that returns a png shows that image in the switcher, the menu, the Clients table and the client user's block, and a client saved with no website still shows initials. A manager does not see Add client. A manager can set and clear the website on Business hours. A `http://` or `https://127.0.0.1` value is rejected and creates nothing. A hostname that resolves to `10.0.0.0/8` or `169.254.169.254`, or that redirects there, stores no bytes and opens no connection to that address.

**Tests:** `api/src/modules/projects/favicon.test.ts` with a local https fixture (public address stubbed; the private-address cases assert no connection). Extend `projects.test.ts` for the optional field, the 422, and `hasFavicon`. A web test that `Avatar` renders the image and falls back to initials. One Playwright path is not required.

## S2 · Delete a client

**Person story:** As a super admin I can delete any client, after I confirm, so a client that should not be in the portal is gone, along with its leads and its users.

**Screens:** On each Clients home row, a small secondary button, trash icon, accessible name "Delete {name}". Super admin only; a manager does not get the button. It sits in the last cell. `ClickRow` already ignores clicks on a `button`, so the row still opens the client when the person clicks elsewhere. The button does not submit a form.

The dialog is the existing `Modal`, same behaviour as Disconnect (`web/src/components/integrations/disconnect-dialog.tsx`):

- Title: "Delete {name}?".
- Removes: this client, its leads, contacts, chats, tasks, pipeline, connectors and saved sign-ins, and its client users. Those people are signed out and cannot sign in again.
- Stays: the audit history.
- After: this cannot be undone. A platform may keep trying to send leads until the connection is removed there.
- Cancel has the focus. Confirm is secondary, label "Delete client". While the request runs, Confirm shows loading, Cancel is disabled, Esc and the scrim do not close, and a double click sends one request.
- On success: toast "{name} deleted", the row is gone, and if that client was the open one the app goes to `/clients`. Focus moves to the client search. On cancel, focus returns to the Delete button.

The Clients home already has Add client as its one Spectrum primary. This button does not take that role.

**Contract (its own additive `contracts:` commit, tell Alex first):**

- `actionRoles['project.delete']` = super admin only. `session.test.ts` counts it as staff-forbidden for manager and client, same as `project.create`.
- `knownAuditActions` += `project.deleted`.
- `deleteProjectRequest`: `{ projectId: uuid }`. `deleteProjectResponse`: `{ ok: z.literal(true) }`.

Append the same lines to `docs/specs/CONTRACTS.md` §1 (the permission table) and the change log.

**Route:** `DELETE /projects/:id` (`access: session`, action `({ body, params }) => ({ action: 'project.delete', projectId: params.id })`, body `deleteProjectRequest`, `audit: one`). `body.projectId` must equal the path. Web Server Action `deleteProject` checks `can(session, 'project.delete')` again before calling the api.

**Who is refused:** a manager gets 403. A client user gets 404 for any other client's id and 403 for their own (the route plugin: a client whose `projectIds` do not include the id is `NOT_FOUND`). The button is hidden for both.

**Rules** (`api/src/modules/projects/delete.ts`):

1. `can(session, 'project.delete')` again inside the service. Missing or mismatched id: `NOT_FOUND`.
2. Do not call Meta, Google, TikTok, LinkedIn, Snapchat or WhatsApp. The cascade deletes `integrations` and `integration_tokens`, which is what stops this CRM accepting those calls. The dialog says the platform may keep trying.
3. One `withSystem(projectId)` transaction:
   1. Read the project. No row: `NOT_FOUND`, and no audit row.
   2. Read `project_members` for this project and the matching `users`. Every member must have role `client`. Any other role aborts the transaction with `CONFLICT` and deletes nothing. (Memberships are client users only; this is the backstop.)
   3. Insert `project.deleted` (actor, entity `project`, `entityId` the project id, meta `{ name }`).
   4. Delete `webhook_events` whose `project_id` is this client.
   5. Delete the `projects` row. The existing `on delete cascade` removes tenant rows, memberships and tokens.
   6. Delete those user ids through a new `removeClientUsersTx(tx, userIds)` exported from `api/src/modules/auth/index.ts`. It deletes nothing unless every id has role `client`, and it deletes only those ids. Sessions, trusted devices and auth tokens cascade from `users`. Tell Alex before this commit; it is the one edit in his module.
4. A second delete finds no row and returns `NOT_FOUND`. It does not write another audit row.
5. Jobs already in the queue that load this project and find it gone keep their current `NOT_FOUND` behaviour. This spec adds no sweeper.

**Errors:** `NOT_FOUND` 404, `FORBIDDEN` 403, `CONFLICT` 409 if a membership is not a client user (nothing is deleted; the person sees a generic conflict message). No partial delete: the transaction rolls back.

**Done when:** a super admin confirms and the client disappears from the Clients home and the switcher; its leads, contacts, messages, tokens and client users are gone; those users' next request is signed out; the audit row remains and is readable on the audit screen; a manager gets no button and a 403; cancelling the dialog deletes nothing.

**Tests:** `api/src/modules/projects/delete.test.ts` on real Postgres. Assert the cascade (a lead, a token row, a membership), the user and session are gone, `audit_log` for that project still has its older rows plus `project.deleted`, `webhook_events` for that project are gone, a manager is 403, a second delete is 404, and a forced non-client member rolls back. A web test opens the dialog, cancels, then confirms once.

## Dependencies

F2b (Add client, Clients home, Business hours) is already in the tree. S2's user deletion goes through auth's `index.ts`. R4 is not a dependency.

## Out of scope

- Letting a manager create a client.
- A website field on Invite client user or Invite manager.
- Uploading a logo, SVG icons, a third-party icon service, and a scheduled re-fetch.
- Typing the client's name to confirm, and a soft-delete or archive.
- Deleting or editing audit rows.
- Unsubscribing the client at Meta, Google, TikTok, LinkedIn, Snapchat or WhatsApp.
- Arabic and French strings.

## Added after this spec (recorded 2026-12-23)

S1 and S2 shipped in `51f8620` (icon fetch hardened in `bfa9c5f`). Later commits under the same `R5:` prefix added the items below; they were asked for in chat, not written here first.

| Commit | What shipped |
|---|---|
| `e2d2713` | Edit a client's name, city and industry from the Clients row. |
| `7146a1a` | **Delete a manager** (`DELETE /users/:id`, `user.manage`, super admin only): only a `manager` row; the super admin, yourself (`CONFLICT`) and client users are refused; one `user.deleted` audit row with no personal data. **Delete a contact** (`DELETE /contacts/:id?projectId=`, `contact.delete`, staff only): a hard delete of the person, their leads (notes, tasks, timeline, unsent conversions) and WhatsApp chats; every (source, external id) of their leads goes to `deleted_lead_keys` first so a source cannot bring them back; one transaction, one audit row. Both behind a confirmation dialog. |
| `5ec43f7` | One edit menu on the managers table for reset tour and delete. |
| `291850b` | Route isolation covers both delete routes: a client user gets 403 on its own project and 404 on another, and nothing is deleted. |

Mobile ([M0](M0-mobile-app.md)): none of these are on the phone; they stay on web.
