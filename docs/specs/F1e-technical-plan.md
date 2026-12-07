# F1e · Technical plan (John)

Owner: B (John) · Spec: [F1e](F1e-audit-viewer.md) · Tracker: F1.6 · API read: Alex, F1d (`GET /audit`, already shipped)
Written 2026-12-02. Research only; nothing in `api/src/modules/audit` is edited.

**Goal:** The super admin opens Audit log and sees who did what, where and when. Filters for user, action, client and date run on the existing keyset read, and a manager or a client user never reaches the page or the rows.

## Acceptance criteria

Copied from [F1e](F1e-audit-viewer.md):

- [ ] Super admin filters audit rows by user, action, client, date.

Spec edge cases (same file, not checkboxes): anyone but the super admin is forbidden; system and client actors read "System" / "Client user (name, client)"; large ranges paginate; times show a zone. Out of scope: export, edit, delete.

## Starting point

| Piece | State |
|---|---|
| `GET /audit` | Done. `userId`, `action`, `projectId`, `from`, `to`, keyset `cursor`, `limit` 1–100 default 50. `audit.read` is super admin only. `api/src/modules/audit/routes.test.ts` already proves 403 for manager and client, and filter combinations on inserted rows. |
| Contract `auditQuery` / `auditPage` / `knownAuditActions` | Done. Web copy is generated. No new route, no new query field. |
| Web page, `audit.json`, data reader, nav `ready` | Missing. Nav item exists and is hidden (`READY` has no `audit`). |
| Human action labels | None. Catalog is machine keys only. `user.locale_changed` is written and is not in the catalog. |

**No API change.** The screen calls `listAudit` through `apiCall(auditPage, '/audit?…')`. Do not import the api module from `web/`.

## Build steps

Each step is at most one hour, ends with `node scripts/verify.mjs`, and is one commit. No migration.

### 1 · Address, zone bounds, actor line (1 h) — moves the date edge case and the actor edge case

Files:

- `web/src/lib/audit-url.ts` — parse `userId`, `action`, `projectId`, `from`, `to` (`YYYY-MM-DD`), `cursor`. Drop `cursor` when any filter changes. Build the api query: calendar days become inclusive ISO instants in the active zone (D1). Pass `cursor` through untouched. Omit empty filters. Fixed `limit=50`.
- `web/src/lib/audit-present.ts` — `actorLine(entry)` and `actionLabel(action, t)`. No meta rendering (D3).
- `web/src/lib/audit-url.test.ts`, `web/src/lib/audit-present.test.ts`.

Tests: Dubai vs Casablanca day bounds (a row at 20:30Z is 5 Feb in Dubai and 4 Feb in Casablanca); `from` after `to` yields a query the api will answer empty; cursor is opaque; system / client user / staff / missing name; a fixture `meta` with `reason`, `datasetId` and an email-like string is not part of the actor line or the action label.

### 2 · Screen (1 h) — moves the acceptance criterion

Files:

- `web/src/lib/data/audit.ts` — `getAudit(query)` → `apiCall(auditPage, '/audit?…')`.
- `web/src/app/[locale]/(app)/audit/page.tsx` — `guardRoute('audit')` with **no** project id. Parallel: `getAudit`, `getProjectOptions()`, `getUsers({ kind: 'manager' })`, and client users only when a client is selected (D5). Map users to `{ id, name }` before they reach the client. Never pass `email`.
- `web/src/app/[locale]/(app)/audit/loading.tsx` — toolbar + row skeletons, `role="status"`.
- `web/src/components/audit/audit-screen.tsx` — flush `Card`, `CardToolbar`, three `Select`s (user, action, client), two date inputs, `Table`. Footer is an "Older" link when `nextCursor` is set (D2). `EmptyState` for no rows.
- `web/messages/en/audit.json` — filters, columns, empty (none / no match), actor strings, one label per `knownAuditActions` key, "Older".
- `web/src/lib/i18n/request.ts` — add `audit` to `MESSAGE_MODULES` and `CLIENT_MODULES`.
- `web/src/lib/nav/config.ts` — add `'audit'` to `READY`.
- `web/src/lib/nav/routes.test.ts` — super-admin agency keys become `['clients', 'connections', 'team', 'audit']`. Manager and client stay without it.

`structure.test.ts` starts requiring `guardRoute('audit')` once the page exists. Errors use the shell `error.tsx`. No new `can()` action. The read writes no audit row.

### 3 · Stubbed end-to-end (1 h) — proves the criterion on the screen

Files:

- `web/tests/e2e/support/fixtures.ts` — audit rows: staff, client user, system; two clients; two dates; one row whose `meta` holds a reason string and a dataset id.
- `web/tests/e2e/support/fake-api.ts` — `GET /audit`. Non-super-admin → 403 `FORBIDDEN`. Apply the same filters and keyset page as the contract. Return `auditPage`.
- `web/tests/e2e/stubbed/audit.spec.ts`.

Tests: see Test plan. This is the screen path. The api suite already covers the database.

### Optional, only if D4 is yes · catalog line (15 min, own commit)

`api/src/contracts/audit.ts`: append `user.locale_changed`. Run `node scripts/sync-contracts.mjs`. Commit `contracts: add user.locale_changed to the audit catalog`. Tell Alex before the push. No service edit. The screen label is one more key in `audit.json`.

## Shared or risky

| Change | Who |
|---|---|
| None in `api/src/modules/audit`, no migration, no worker, no `lib/` change | Nobody, if D4 is no |
| `knownAuditActions` += `user.locale_changed` | Shared. Own `contracts:` commit. Tell Alex. Then `node scripts/sync-contracts.mjs`. Do not hand-edit `web/src/contracts`. |

`GET /users` cannot list every person in one call (managers only, or one client's users). Do not add a users route. `GET /projects/options` already returns `id`, `name`, `timezone` for the client filter and the zone lookup.

## Data, routes, screen, permissions

**Data model.** No change. `audit_log` stays append-only. The screen reads `auditPage`: `at`, `actorKind`, `actorName`, `projectName`, `action`, plus `projectId` only to pick a zone. It does not read `meta`, `entity`, `entityId`, or `actorId` into the table.

**API.** Existing only:

| Route | Used for | can() | Audit written |
|---|---|---|---|
| `GET /audit` | the table | `audit.read` (super admin) | none |
| `GET /projects/options` | client filter + zone | `agency.read` (staff) | none |
| `GET /users?kind=manager` | staff in the user filter | `user.manage` | none |
| `GET /users?kind=client&projectId=` | that client's users, only after a client is chosen | `user.manage` on that project | none |

**Screen** `/audit` (agency, not under `/p/<id>`).

| State | What |
|---|---|
| Rows | When (with zone), Who, Action, Client |
| Empty, no filters | "No audit entries yet." |
| Empty, some filter | "Nothing matches these filters." + clear |
| Loading | `loading.tsx` skeletons |
| Error | shell `error.tsx` |
| Older | link keeps the filters and sets `cursor`; 50 rows a page |

**Who.** Staff name. `actorKind: client` → "Client user ({name}, {client})". `actorKind: system` → "System". Missing name → "Unknown user". Missing client on a client actor → the name only.

**Permissions.** Page: `guardRoute('audit')` → in-shell not-found for manager, client, and `pending_2fa`. Data: existing `audit.read`. No new action. No audit row for opening the log.

**Safe text.** Action label from the catalog, raw `noun.verb` if the key is unknown. The table never prints `meta`. User options are names, not emails (`userSummary.email` stays on the server).

## Test plan

Already green, do not rewrite: `api/src/modules/audit/routes.test.ts` — manager and client `GET /audit` → 403, no session → 401, super admin → 200; user + action + client + from + to on inserted rows; keyset pages.

New:

- `audit-url.test.ts` / `audit-present.test.ts` (step 1).
- `routes.test.ts`: Audit log is in the super-admin agency nav only. `structure.test.ts` checks `guardRoute('audit')` by itself.
- Stubbed `audit.spec.ts`, signed in as `admin@example.test`, `manager-fr@example.test`, `client@example.test`:
  - Super admin: nav link, table, a combined filter (user + action + client + date) leaves one fixture row, "Older" loads the next cursor page without repeating a row, a time shows a zone name.
  - Manager and client: no nav link; `/audit` is the in-shell not-found. The fake api returns 403 if the page is requested anyway.
  - The reason string and dataset id from `meta` are not visible.

## Edge cases

- Manager or client: not-found on the page (`routes.ts` `audit` is super admin only) and 403 on `GET /audit` (route `audit.read` plus RLS). Call `guardRoute('audit')` with no project id; a project id makes `canViewRoute` false even for the super admin.
- Payload: redaction already drops token, email, phone and body keys, and caps meta at 2 KB. Residual free text (`meta.reason`, `datasetId`, owner uuids) is safe only because the screen does not render `meta`.
- Dates: the api compares instants, `from` and `to` inclusive, and rejects a bare date. The page expands a calendar day in the active zone (selected client's zone, otherwise Asia/Dubai) to `[start, end]` of that day. A wide range is 50-row cursor pages, not one long response. `limit` stays 50.
- A user filter cannot select "System" (`actor_id` is null). System rows show in the unfiltered log and drop out when a user is chosen. That matches the api.
- Changing a filter clears `cursor`. The cursor is not decoded in the web app.
- A row with no project (sign-in) has no client zone; it uses Asia/Dubai and still prints the zone name.
- `user.locale_changed` is missing from the dropdown until D4. If it appears in a page, the cell shows the raw key.

## Definition of done

- The acceptance checkbox is ticked in the spec only after the three steps are green.
- `node scripts/verify.mjs` passes (web). If D4 landed: `node scripts/sync-contracts.mjs` then `node scripts/verify.mjs --all`.
- Stubbed e2e: `cd web && pnpm exec playwright test --project=stubbed tests/e2e/stubbed/audit.spec.ts`.
- Tracker, once at the start of step 2 and once at the end: `node scripts/track.js F1.6 --status now --pct 40 --note "Audit screen started"` then `--status done --pct 100 --note "Audit log screen shipped"`.
- Strings in `audit.json`. Logical Tailwind only. No new dependency. No audit row written by the read.

**Cut first if late:** D4 catalog line; the clear-filters button (empty copy is enough); Casablanca test (keep the Dubai bound); AR screenshot (English e2e only). Do not cut the 403 path, the cursor, or hiding `meta`.

## Open decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Which zone for times and for the date inputs? The entry has no timezone. Architecture says the project's zone. Sign-in rows have no project. | Per row: that client's zone from `GET /projects/options`. No project, or an unknown project: **Asia/Dubai**. Date inputs use the selected client's zone, otherwise Asia/Dubai. Every time is printed with `zoneLabel`. |
| D2 | Page numbers or the existing cursor? `Pagination` needs a total the api does not return. | **Cursor.** "Older" link, 50 rows, filters in the query string. Do not change `auditPage`. Do not reuse `Pagination`. |
| D3 | Show `meta`? | **No.** Columns are When, Who, Action, Client. That is the spec ("who, what, where, when"). A detail column would need an allowlist and is not in this ship. |
| D4 | Add `user.locale_changed` to `knownAuditActions`? | **Yes, as its own `contracts:` commit, tell Alex.** The row is already written. If you want zero shared edits, skip it: the dropdown omits it and a row still shows the raw key. |
| D5 | Where do user-filter names come from? | **No new endpoint.** The signed-in super admin (name from `guardRoute`) + managers. After a client is chosen, add that client's users. Labels are names only. |
| D6 | Action dropdown contents | Every `knownAuditActions` key, including `conversion.retried` (listed, not written yet). Unknown keys still render if a page contains them. |
