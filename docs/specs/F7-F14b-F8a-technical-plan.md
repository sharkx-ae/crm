# F7 + F14b + F8a · Technical plan: website forms, CSV import, integrations hub, wizard, bell, stages, kanban

Owners: F7 and F8a John (B), F14b Alex (A). Written 27 Nov 2026 for **one implementer, one pass**.
Inputs: CLAUDE.md, [F7](F7-website-csv.md), [F14b](F14b-hub-ui.md), [F8a](F8a-stages-kanban.md), PRD F7 / F8 / F14, CONTRACTS §4–§6, ORDER, ARCHITECTURE §3–§8 and §10, the F3a plan (the format this file follows), the brand rules in CLAUDE.md, the mockup sections for the snippet modal, CSV modal, Integrations, Connections, bell and kanban, and the code on `master` (migration `0005` is the latest).

Rules this plan keeps: no new dependencies (no `@dnd-kit`, no CSV library; Node `crypto` + hand-written parser only); web (pages, Server Actions, BFF) → api route → service → db; the browser never calls the api; tenant data only through `withTenant` / `withSystem`; every mutation `can()` + one audit row; no PII, tokens or message bodies in logs; no file storage (R2); fixture-only for Meta and every other third-party platform.

**NEEDS USER ANSWER: none.** All eight decisions below are settled. Decision 6 is native drag, not a package. Override that before implementation if a package is wanted; otherwise the implementer does not ask again.

**Decisions (this plan):**

1. The snippet posts to the **web** app, `POST /api/forms/:key`. That route always answers **204 empty**. It proxies to api `POST /forms/:key`, which is `access: 'anon'` (internal token required), not `public`.
2. The CSV file is parsed in the request and **not stored**. Parsed rows live in `csv_imports` until the worker finishes. The job payload stays `{ projectId, uploadId, mapping }`.
3. Real adapters this pass: WhatsApp (`qr`), website (`snippet`), CSV (`upload` + `mapping`). Meta, Google, TikTok, LinkedIn and Snapchat are cards with Connect disabled (`awaiting`). YouTube is not its own card.
4. The bell reads `notifications` and polls a small BFF every 30s. `/api/events` stays F14a's.
5. Stage CRUD is `pipeline.manage`. A lead move is `lead.update`. Delete-and-reassign is one transaction and one audit row. Clients get 403, and RLS already hides `pipeline_stages`.
6. Drag and drop is pointer + keyboard, no package.
7. One `contracts:` commit first. At most one migration per feature (`0006` F7, none for F14b, `0007` F8a), generated after `git pull --rebase`.
8. Build order is the spine in §11. F7's api lands before the hub so the registry can import real descriptors. F8a stays last so the migration lane stays one-at-a-time. The wizard shell lands before the website and CSV steps that plug into it.

---

## 1. Current state vs target

| Item | Exists? | Action |
|---|---|---|
| `ingestLead` / `ingestLeadTx` | yes; mapping via `lead_forms.external_form_id`; per new lead, `afterCommit` notifies manager + super admin + client | Keep. CSV calls `ingestLeadTx` and **does not** run `afterCommit` (§6.2). Website calls `ingestLead` so a form still rings the bell |
| `lead_forms` | yes; unique `(integration_id, external_form_id)`; `client_access` write; no origins | + `origins text[]`, global unique on `external_form_id`, system key-lookup policy (§3) |
| `POST /forms/:key`, snippet, `forms.js` | no (`app.ts` comment names the route) | §5, §6.1 |
| `csv.import` queue | slot only, `retryLimit: 0`, no handler | Fill the handler. Keep `retryLimit: 0` |
| CSV parser / upload table | no. `web/src/lib/csv.ts` only **writes** CSV | Hand-written parser in the api. Do not parse in the browser |
| `integrations` + `integration_tokens` | yes. WhatsApp connect sets `status: connected`, `mode: live`, `account_label` | Hub **badge** does not read `mode` (§6.3). Do not change the WhatsApp write (F3a test expects `live`) |
| Adapter registry, wizard actions | Zod `connectDescriptor` + `choice` only | `modules/integrations/hub` (§4) |
| `notifications` + `notify` / `notifyTx` | yes. No list or mark-read route. Kinds include `new_lead`, `new_message`, `task_due`, `connection_issue`, `no_reply`, `client_marked` | Bell routes (§5). No new kind. No producer for task or connection rows (F8b, F14a) |
| `GET /api/events` | contract only. F14a owns it | Do not build it |
| `useAutoRefresh` | yes (leads). Pauses while hidden | Reuse for the bell at 30s (§6.4) |
| Integrations page | temporary F3a page + `WhatsAppConnect` | Replace the page. Keep `WhatsAppConnect` props: `projectId`, `appId`, `configId`, `graphVersion`, `nonce`, `onConnected` |
| CSP `isMetaPath` | true only for `/<locale>/p/<id>/integrations` | **Leave it.** The wizard is a dialog on that page, not a sub-route |
| Nav `READY` | clients, team, overview, leads, contacts, settings | F14b adds `integrations` and `connections`. F8a adds `pipeline` |
| `pipeline_stages` | created with the client: New, Contacted, Qualified, Visit booked, Won, Lost. Index on `(project_id, position)`, not unique. `client_access` none | Unique `(project_id, position)`. CRUD + board. Do not rename Won/Lost (those are stage names; the hidden Won/Junk **statuses** are a different thing) |
| `@dnd-kit` | not installed | Do not add it |
| Rate-limit rules | login, code, reset, token, alert | + `formIp`, `formKey` |
| `app.ts` registrations | health, meta webhook, auth, audit, projects, leads, contacts, reports, whatsapp | + forms, csv, hub, notifications, pipeline (§7 table) |

Spec deviations (recorded here so the docs commit can mirror them):

- The snippet's public URL is the **web** origin, not the api host the mockup shows (`api.sharkx.ae/forms.js`). `forms.js` is `web/public/forms.js`.
- `POST /forms/:key` is `anon`, not `public`, so `x-client-ip` is trusted only after the internal token (ARCHITECTURE §6). A `public` route would rate-limit the web server's address, not the visitor.
- CSV mapping is **not** `saveFormMapping`. There is no CSV lead form. The mapping rides on the job. The website wizard has no mapping step this pass (the mockup is snippet + origins only).
- The hub badge comes from the adapter registry, not `integrations.mode`.
- The QR step does not poll. It mounts `WhatsAppConnect`, which already waits on the SDK callback with its own timeout.
- The bell does not use `/api/events`.

---

## 2. Contract changes (one `contracts:` commit, T0, before any route push)

All additive. `CONTRACTS_VERSION` stays `2.0.0`. After it: `node scripts/sync-contracts.mjs`. Both apps typecheck. Tell John and Alex before the push (§13).

### 2.1 `common.ts`

No new enum value. `notificationKind` is unchanged: a CSV import does not invent a bell kind. `healthState` and `mode` are reused (`mode` is the badge: live / fixture / awaiting).

### 2.2 `hub.ts` (new)

```ts
export const hubPlatform = z.enum([
  'whatsapp', 'meta', 'google', 'tiktok', 'linkedin', 'snapchat', 'website', 'csv',
]);
export const stepKind = z.enum(['oauth', 'select', 'mapping', 'qr', 'snippet', 'upload']);
export const connectStep = z.object({ kind: stepKind, labelKey: z.string().min(1).max(80) });

export const hubCard = z.object({
  platform: hubPlatform,
  release: mode,             // badge. From the registry, never from integrations.mode
  status: healthState,       // from the row, or not_connected when there is no row
  accountLabel: z.string().nullable(),
  lastDataAt: iso.nullable(),
  note: z.string().nullable(),
  connectEnabled: z.boolean(),
  reasonKey: z.string().nullable(), // set when connectEnabled is false
});
export const hubResponse = z.object({ cards: z.array(hubCard) });

export const connectionsQuery = z.object({
  attention: z.enum(['needs', 'all']).default('needs'),
});
export const connectionRow = hubCard.extend({
  projectId: z.uuid(),
  projectName: z.string(),
});
export const connectionsResponse = z.object({ rows: z.array(connectionRow) });

export const startConnectRequest = z.object({ platform: hubPlatform, projectId: z.uuid() });
export const startConnectResponse = z.object({
  platform: hubPlatform,
  integrationId: z.uuid().nullable(),
  steps: z.array(connectStep),
  release: mode,
  connectEnabled: z.boolean(),
  reasonKey: z.string().nullable(),
  // Present for website only. The key is a capability; the response is the one place it is returned.
  snippet: z.object({
    formId: z.uuid(),
    key: opaqueToken,
    origins: z.array(z.string()),
  }).optional(),
});

export const listChoicesQuery = z.object({ projectId: z.uuid() });
export const listChoicesResponse = z.object({ choices: z.array(choice) }); // choice already in functions.ts
export const saveChoicesRequest = z.object({
  projectId: z.uuid(),
  ids: z.array(z.string().min(1).max(64)).max(50),
});
```

`startConnect` does **not** return Meta's app id. The page keeps reading `getMetaWebEnv()` and passing it to `WhatsAppConnect`, as F3a does.

### 2.3 `forms.ts` (new)

```ts
export const origin = z.string().url().max(200); // scheme + host + port, no path
export const saveOriginsRequest = z.object({
  projectId: z.uuid(),
  origins: z.array(origin).min(1).max(20),
});
export const formSnippetResponse = z.object({
  formId: z.uuid(),
  key: opaqueToken,
  origins: z.array(origin),
  scriptPath: z.literal('/forms.js'),
});
export const formAcceptResponse = z.object({ ok: z.literal(true) }); // api only; the browser never sees it
```

### 2.4 `csv.ts` (new)

```ts
export const csvMapping = z.record(
  z.string().min(1).max(200),
  mappingTarget, // leads.ts: name | phone | email | custom | notes | ignore
);
export const csvStageResponse = z.object({
  uploadId: z.uuid(),
  headers: z.array(z.string()).min(1).max(50),
  sample: z.array(z.string()),          // first data row, same length as headers; may be empty strings
  suggested: csvMapping,
  rowCount: z.number().int().min(1).max(10_000),
});
export const csvStartRequest = z.object({ projectId: z.uuid(), mapping: csvMapping });
export const csvImportResponse = z.object({
  uploadId: z.uuid(),
  status: z.enum(['staged', 'running', 'done', 'failed']),
  rowCount: z.number().int().nonnegative(),
  summary: z.object({
    created: z.number().int().nonnegative(),
    merged: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    already: z.number().int().nonnegative(),
  }),
  // Reason codes and row numbers only. Never a cell value.
  skips: z.array(z.object({
    row: z.number().int().positive(),
    reason: z.enum(['no_contact']),
  })).max(50),
});
```

The job payload in `jobs.ts` is **not** edited:

```ts
'csv.import': z.object({
  projectId: z.uuid(),
  uploadId: z.uuid(),
  mapping: z.record(z.string(), z.string()),
})
```

`mapping` values are `mappingTarget` strings. The worker parses them with `csvMapping` and rejects the job if a value is unknown (no partial import).

### 2.5 `pipeline.ts` (new)

```ts
export const stageName = z.string().trim().min(1).max(40);
export const stage = z.object({
  id: z.uuid(),
  name: stageName,
  position: z.number().int().positive(),
  leadCount: z.number().int().nonnegative(),
});
export const stagesResponse = z.object({ stages: z.array(stage) });
export const createStageRequest = z.object({ projectId: z.uuid(), name: stageName });
export const renameStageRequest = z.object({ projectId: z.uuid(), name: stageName });
export const reorderStagesRequest = z.object({
  projectId: z.uuid(),
  ids: z.array(z.uuid()).min(1).max(20),
});
export const deleteStageRequest = z.object({
  projectId: z.uuid(),
  moveTo: z.uuid().optional(),
});
export const moveLeadStageRequest = z.object({ projectId: z.uuid(), stageId: z.uuid() });
export const moveLeadStageResponse = z.object({
  leadId: z.uuid(),
  stageId: z.uuid(),
  changed: z.boolean(),
});

export const boardCard = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  campaign: z.string().nullable(),
  status: leadStatus,
  ownerName: z.string().nullable(),
});
export const boardColumn = z.object({
  stage: stage.omit({ leadCount: true }),
  total: z.number().int().nonnegative(),
  cards: z.array(boardCard).max(50),
});
export const boardResponse = z.object({ columns: z.array(boardColumn) });
```

There is no client variant of `stagesResponse` or `boardResponse`. A client never gets that JSON (§7).

### 2.6 `notifications.ts` (new)

```ts
export const notificationItem = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  projectName: z.string(),
  kind: notificationKind,
  refId: z.uuid().nullable(),
  read: z.boolean(),
  createdAt: iso,
  // Display only. No phone, email, token, stage, owner, or message body.
  title: z.string(),
});
export const notificationsQuery = z.object({ projectId: z.uuid().optional() });
export const notificationsResponse = z.object({
  unread: z.number().int().nonnegative(),
  items: z.array(notificationItem).max(30),
});
export const markNotificationsReadRequest = z.object({ projectId: z.uuid().optional() });
export const markNotificationsReadResponse = z.object({ marked: z.number().int().nonnegative() });
```

### 2.7 `audit.ts`

`knownAuditActions` += the following. One row each. `meta` never contains a form key, a token, a phone, an email, a message body, or a CSV cell.

| Action | Entity | When | meta |
|---|---|---|---|
| `integration.connect_started` | `integration` | every successful `startConnect`, including a reconnect. Website key creation is this same row, not a second one (`meta.keyCreated`) | `{ platform, reconnect, keyCreated? }` |
| `form.key_rotated` | `lead_form` | rotate | `{ platform: 'website' }` |
| `form.origins_saved` | `lead_form` | origins saved | `{ count, connected }` |
| `csv.staged` | `csv_import` | upload accepted | `{ uploadId, rows }` |
| `csv.import_started` | `csv_import` | job enqueued | `{ uploadId, rows }` |
| `stage.created` | `pipeline_stage` | add | `{ position }` |
| `stage.renamed` | `pipeline_stage` | rename | `{}` |
| `stage.reordered` | `project` | reorder | `{ ids }` (stage ids only) |
| `stage.deleted` | `pipeline_stage` | delete | `{ moved, toStageId }` (`toStageId` null when nothing moved) |
| `lead.stage_changed` | `lead` | kanban move that changes the stage, and a no-op move | `{ from, to, changed }` stage ids |
| `notification.read` | `notification` | mark read | `{ count }` |

Every new mutating route declares `audit: 'one'`, except `POST /forms/:key` which declares `audit: 'none'` (§5). `integration.connected` stays the WhatsApp connect row (F3a). Do not also write it for website or CSV.

### 2.8 `index.ts`

`export *` from `hub.ts`, `forms.ts`, `csv.ts`, `pipeline.ts`, `notifications.ts`.

### 2.9 What the docs commit records

CONTRACTS.md change line (additive, this pass): the files above, the audit actions, and the §6 correction that `POST /forms/:key` is called by the web BFF with the internal token (`anon`), while the snippet's 204 is `POST /api/forms/:key` on web. ARCHITECTURE §5 maintenance gains the `csv_imports` prune. ARCHITECTURE §7 website row points at the web URL.

---

## 3. Data model

Next free migration numbers **as of this plan**: `0006` then `0007`. Re-check after `git pull --rebase`. Never edit `0000`–`0005`. Generate, then append policy SQL to the **unpushed** file the same day (drizzle does not emit RLS). Push that day.

### 3.1 F7 migration (one file, expected `0006`)

| Change | Why |
|---|---|
| `lead_forms.origins text[] not null default '{}'` | Allowlist. Exact browser `Origin` values |
| unique `lead_forms_external_form_id_unique` on `external_form_id` | Public lookup is by key alone. Meta/Google ids are globally unique; our key is 32 random bytes (base64url, 43 chars) and cannot collide with a numeric platform id |
| `lead_forms_key_read` | `FOR SELECT TO app_system USING (app_project_id() IS NULL)`. `withSystem(null)` otherwise sees no row (same gap F3a recorded for `wa_numbers`). `app_user` is not on this policy |
| `csv_imports` | Ephemeral parsed rows. Not a file, not R2 |

`csv_imports` columns:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk | This is the job's `uploadId` |
| `project_id` | uuid not null | tenant |
| `status` | text not null | `staged` \| `running` \| `done` \| `failed` |
| `headers` | jsonb text[] | |
| `mapping` | jsonb | null until start |
| `rows` | jsonb | array of string arrays, one per data row. **PII. No route returns it** |
| `cursor` | int not null default 0 | next row index to process |
| `summary` | jsonb not null default `{"created":0,"merged":0,"skipped":0,"already":0}` | rewritten in the same transaction as each row |
| `error` | text null | a code (`too_many_rows` never gets here; it fails before insert). Never a cell |
| `created_at` / `finished_at` | timestamptz | |

`client_access`: **`none`**. A client user can import (`integration.manage`) but must not `SELECT` the raw rows. The summary route is `withSystem(projectId)` **after** `can()`, and returns `csvImportResponse` only.

Policies, same shape as `change_feed_prune`:

- `csv_imports_prune_read` / `csv_imports_prune`: `FOR SELECT` / `FOR DELETE TO app_system USING (app_project_id() IS NULL AND (finished_at < now() - interval '7 days' OR (status = 'staged' AND created_at < now() - interval '1 day') OR (status = 'running' AND created_at < now() - interval '1 day')))`.

The worker's normal read uses `withSystem(projectId)`, which the standard tenant policy already allows. The prune policies exist only for `withSystem(null)`.

A `running` row older than a day is deleted, not resumed. `retryLimit` is 0, so a dead worker does not continue the job. The user uploads again. Rows already ingested stay ingested (`external_id`).

### 3.2 F14b migration

None. Hub, wizard and bell use `integrations`, `lead_forms`, `notifications`, `wa_numbers`.

### 3.3 F8a migration (one file, expected `0007`)

| Change | Why |
|---|---|
| unique `pipeline_stages_project_position_unique` on `(project_id, position)` | Reorder must not land two stages on one position |
| unique index `pipeline_stages_project_name_lower` on `(project_id, lower(name))` | "New" and "new" are the same stage |

Before generating, this must return no rows:

```sql
select project_id, position, count(*) from pipeline_stages
group by 1, 2 having count(*) > 1;
```

Create-client already inserts positions `1..6`. No backfill. No RLS change (`pipeline_stages` is already `none`).

### 3.4 RLS registry

`tests/helpers/access.ts`: add `csv_imports: 'none'`. `tests/rls/structure.test.ts` length assertion moves from 19 to 20. `tests/rls/isolation.test.ts` gains a `csv_imports` factory and the usual cross-client / client-deny cases. Add one test that `app_system` with **no** project id can select a `lead_forms` row (the key policy) and `app_user` with no context cannot.

`api/src/db/schema/index.ts` (append-only): export `modules/integrations/csv/schema.ts`.

### 3.5 What is not a new table

One website form per client: one `integrations` row (`platform = 'website'`) and one `lead_forms` row. `external_form_id` is the key. `ingestLead`'s `formId` is that key, which already selects `lead_forms.mapping`. Origins live on that same row. Rotation updates `external_form_id` in place (mapping and origins stay). A second snippet per client is out of scope.

---

## 4. Module layout

### 4.1 api

| File | Job |
|---|---|
| `src/contracts/{hub,forms,csv,pipeline,notifications,audit,index}.ts` | §2 |
| `src/routes/forms.ts` | `POST /forms/:key` (`anon`). Constant `{ ok: true }` |
| `src/modules/integrations/website/service.ts` | Key create, rotate, save origins, accept a post (origin, honeypot, rate limit, `ingestLead`) |
| `src/modules/integrations/website/index.ts` | Public API: `acceptFormPost`, `websiteDescriptor`, route registrar if split out |
| `src/modules/integrations/website/schema.ts` | none (uses `lead_forms`) |
| `src/modules/integrations/csv/parse.ts` | Pure parser (§6.2). No I/O |
| `src/modules/integrations/csv/parse.test.ts` | BOM, `;`, quotes, Arabic, 10_001, formula cells kept as text |
| `src/modules/integrations/csv/schema.ts` | `csv_imports` |
| `src/modules/integrations/csv/service.ts` | Stage, start, read summary |
| `src/modules/integrations/csv/routes.ts` | §5 |
| `src/modules/integrations/csv/import-job.ts` | `csv.import` handler |
| `src/modules/integrations/csv/index.ts` | `csvRoutes`, `csvImport`, `csvDescriptor` |
| `src/modules/integrations/hub/registry.ts` | The eight adapters (§6.3) |
| `src/modules/integrations/hub/service.ts` | `listHub`, `listConnections`, `startConnect`, `listChoices`, `saveChoices` |
| `src/modules/integrations/hub/routes.ts` | §5 |
| `src/modules/integrations/hub/index.ts` | `hubRoutes` |
| `src/modules/notifications/read.ts` | List + mark read. Filter `user_id = session.userId` for **every** role |
| `src/modules/notifications/routes.ts` | §5 |
| `src/modules/notifications/index.ts` | Re-export the routes beside `notify` |
| `src/modules/pipeline/service.ts` | Stage CRUD + move + board |
| `src/modules/pipeline/routes.ts` | §5 |
| `src/modules/pipeline/index.ts` | `pipelineRoutes` |
| `src/modules/pipeline/schema.ts` | Unique position + lower(name) |
| `src/modules/leads/schema.ts` | `origins` on `lead_forms` |
| `src/app.ts` | Register the new route plugins |
| `src/worker/registry.ts` | `csv.import` handler. Tag: `() => 'csv'` (no project id in the alert tag's free text beyond the job name; project id is already on the job) |
| `src/worker/jobs/maintenance.ts` | Prune `csv_imports` inside the existing `prune()` |
| `src/lib/rate-limit/index.ts` | `formIp: { limit: 30, windowSec: 60 }`, `formKey: { limit: 60, windowSec: 60 }` |
| `src/lib/http/route.ts` | Optional `bodyLimit?: number` passed to `app.route` (CSV only). Tell Alex: this is his file |
| `tests/fixtures/website/posts.json` | valid, spam, wrong origin |
| `tests/fixtures/csv/*.csv` | BOM, Arabic, semicolon, duplicates, bad row, 10_001 |
| `tests/fixtures/hub/all-steps.json` | One descriptor whose `steps` are all six kinds, plus fake `choices`, for the wizard component |

`defineRoute` gains `bodyLimit` and nothing else. The CSV plugin is encapsulated, with a text parser, the way the Meta webhook scopes its buffer parser:

```ts
scope.removeContentTypeParser('application/json');
scope.addContentTypeParser(
  ['text/plain', 'text/csv', 'application/octet-stream'],
  { parseAs: 'string', bodyLimit: 5 * 1024 * 1024 },
  (_req, body, done) => done(null, body),
);
```

The global JSON limit stays 1 MiB. A CSV over 5 MiB never reaches the parser.

### 4.2 web

| File | Job |
|---|---|
| `src/contracts/*` | Generated only |
| `src/app/api/forms/[key]/route.ts` | Public POST + OPTIONS. No session, no same-origin check. Always 204 empty (§6.1) |
| `public/forms.js` | The snippet. No build step |
| `src/app/[locale]/(app)/p/[projectId]/integrations/page.tsx` | **Replaces** the F3a page. Guard `integrations`. Renders the hub |
| `src/app/[locale]/(app)/connections/page.tsx` | Agency page. Guard `connections` |
| `src/components/integrations/hub.tsx` | Card grid |
| `src/components/integrations/platform-icon.tsx` | Inline SVG paths (Simple Icons shapes, CC0). No package. Meta card also draws Facebook + Instagram at 18px, as the mockup does |
| `src/components/integrations/connection-table.tsx` | Connections table, broken first |
| `src/components/wizard/wizard.tsx` | Shell: step dots, Back, one red primary (§8) |
| `src/components/wizard/steps/{oauth,select,mapping,qr,snippet,upload}.tsx` | One kind each. `mapping` renders the existing `MappingStep`. `qr` renders `WhatsAppConnect` and nothing else |
| `src/components/integrations/whatsapp-connect.tsx` | **Unchanged** |
| `src/components/bell/bell.tsx` | Top-bar button, unread dot, list, mark all |
| `src/components/shell/topbar.tsx` | Mount `<Bell />` before the language menu. John's file |
| `src/lib/actions/{hub,forms,csv,pipeline,notifications}.ts` | `defineAction` → `apiCall` |
| `src/lib/data/{hub,pipeline,notifications}.ts` | `server-only` reads |
| `src/app/api/notifications/route.ts` | Session + `assertSameOrigin`. Proxies `GET /notifications`. The bell polls this, not the api |
| `src/lib/nav/routes.ts` | + `connections` (staff, `agency.read`, not per project) |
| `src/lib/nav/config.ts` | `READY` += `integrations`, `connections` (F14b); += `pipeline` (F8a). Connections sits in the agency group next to Clients, for super admin and manager |
| `src/lib/settings/tabs.ts` | Append `{ slug: 'stages', labelKey: 'tab.stages' }`. Do not reorder: the index redirect stays Client users |
| `src/app/.../settings/stages/page.tsx` | Stage editor. Guard `settings` |
| `src/app/.../pipeline/page.tsx` | Board. Guard `pipeline` |
| `src/components/pipeline/board.tsx` | Columns, pointer drag, keyboard move, `aria-live` |
| `src/components/pipeline/stage-editor.tsx` | Add, rename, up/down, delete |
| `src/components/leads/timeline.tsx` | A `stage_changed` sentence. Unknown kinds still fall through to "Updated" |
| `messages/en/{integrations,shell,pipeline,leads}.json` | §8 |
| `src/lib/i18n/request.ts` | + `'pipeline'` in `MESSAGE_MODULES` and `CLIENT_MODULES`. `integrations` and `shell` are already registered. John's file |
| `src/lib/security.ts` | No change. Do not extend `isMetaPath` |

`WhatsAppCard` and `wa-number-list.tsx` stay. The hub's WhatsApp card renders the number list under the health line (the mockup's number rows). The temporary page's single-card layout goes away.

---

## 5. API surface

`ip` on `anon` is `x-client-ip` after the token check (existing hook). Session routes use a **function** action `(input) => ({ action, projectId })`, matching leads, so a client asking about another client is 404. Do not use a bare string action for `integration.manage`: `route-actions.test.ts` fails the build if a mutating session route's action is a string whose roles include `client`. Leave that test alone.

| Method + url | Access | can() | Audit | Body / query | Response |
|---|---|---|---|---|---|
| `POST /forms/:key` | `anon` | — | `none` | JSON §6.1, ≤ 32 KiB | `{ ok: true }` always. Side effect is the lead row, or nothing |
| `GET /projects/:projectId/integrations` | session | `integration.manage` | (GET) | — | `hubResponse` |
| `GET /connections` | session | `agency.read` | (GET) | `connectionsQuery` | `connectionsResponse` |
| `POST /projects/:projectId/integrations/:platform/connect` | session | `integration.manage` | `one` | `startConnectRequest` without platform (it is in the path) | `startConnectResponse` |
| `GET /projects/:projectId/integrations/:platform/choices` | session | `integration.manage` | (GET) | — | `listChoicesResponse` |
| `PUT /projects/:projectId/integrations/:platform/choices` | session | `integration.manage` | `one` on success | `saveChoicesRequest` | `{ ok: true }` |
| `PUT /projects/:projectId/forms/origins` | session | `integration.manage` | `one` | `saveOriginsRequest` | `formSnippetResponse` |
| `POST /projects/:projectId/forms/rotate` | session | `integration.manage` | `one` | `{ projectId }` | `formSnippetResponse` |
| `POST /projects/:projectId/csv-imports` | session | `integration.manage` | `one` | raw CSV text | `csvStageResponse` |
| `POST /projects/:projectId/csv-imports/:uploadId/start` | session | `integration.manage` | `one` | `csvStartRequest` | `csvImportResponse` (status `running`) |
| `GET /projects/:projectId/csv-imports/:uploadId` | session | `integration.manage` | (GET) | — | `csvImportResponse` |
| `GET /notifications` | session | `self` | (GET) | `notificationsQuery` | `notificationsResponse` |
| `POST /notifications/read` | session | `self` | `one` | `markNotificationsReadRequest` | `markNotificationsReadResponse` |
| `GET /projects/:projectId/stages` | session | `pipeline.manage` | (GET) | — | `stagesResponse` |
| `POST /projects/:projectId/stages` | session | `pipeline.manage` | `one` | `createStageRequest` | `stage` |
| `PATCH /projects/:projectId/stages/:id` | session | `pipeline.manage` | `one` | `renameStageRequest` | `stage` |
| `PUT /projects/:projectId/stages/order` | session | `pipeline.manage` | `one` | `reorderStagesRequest` | `stagesResponse` |
| `DELETE /projects/:projectId/stages/:id` | session | `pipeline.manage` | `one` | `deleteStageRequest` | `stagesResponse` |
| `POST /projects/:projectId/leads/:leadId/stage` | session | `lead.update` | `one` | `moveLeadStageRequest` | `moveLeadStageResponse` |
| `GET /projects/:projectId/pipeline` | session | `pipeline.manage` | (GET) | — | `boardResponse` |

Fastify has no body on `DELETE`. Send the JSON body anyway (`defineRoute` already parses `body` for every method). The web action sends it. If a test client strips DELETE bodies, the route still accepts `moveTo` as a query — **do not**. Keep it in the body and test with `app.inject`, which sends it.

`saveChoices` / `listChoices` exist so the wizard contract is real. This pass every real adapter has no `select` step: `listChoices` returns `{ choices: [] }`, and `saveChoices` throws `VALIDATION` (`reason: 'no_select_step'`) **before** any audit row. The route still declares `audit: 'one'` because a future adapter that accepts the call writes one row. Add that action's name in that adapter's own contracts commit, not now. This pass the test expects 422.

Website `startConnect` always writes exactly one `integration.connect_started`. Creating the key is the same transaction, recorded as `keyCreated: true` on that row, not as a second audit action. A reconnect that finds the row writes the same action with `reconnect: true` and `keyCreated: false`.

`POST /forms/:key` declares `audit: 'none'` because a rejection writes nothing and a success writes `lead.created` or `lead.merged` **inside** `ingestLead` (one row, system actor). The route counter cannot be both 0 and 1. Same pattern as the Meta webhook. Tests assert the lead's audit row, not the route counter.

### 5.1 Errors the wizard shows

`AppError` details, mapped by the web to `integrations.reasons.<reason>`. No new HTTP code.

| reason | When |
|---|---|
| `awaiting` | Meta, Google, TikTok, LinkedIn, Snapchat, or WhatsApp when Meta env is unset |
| `platform_role` | Reserved. **No adapter returns it this pass.** The wizard still has the string, and a component test feeds it a fake error. Copy: "You need to be an admin on that platform (Facebook Page, Google Ads, or Snapchat organization) before this connection can finish." |
| `not_configured` | already used by WhatsApp |
| `too_many_rows` | CSV over 10_000 data rows. Nothing stored |
| `file_too_large` | CSV over 5 MiB (map the plugin's 413 to this, on this route only) |
| `last_stage` | `CONFLICT`. The only stage |
| `move_to_required` | `VALIDATION`. The stage still has leads and `moveTo` is missing or equal to itself |
| `name_taken` | `CONFLICT`. `lower(name)` collides |

WhatsApp's existing reasons (`qr_only`, `number_taken`, …) stay on `WhatsAppConnect`. The wizard does not re-map them.

---

## 6. Flows

### 6.1 Website form

1. Staff or the client's own user opens Integrations → Website → Connect. `startConnect('website')` inserts `integrations` (`status: not_connected`, `mode` column `live` because this adapter's release is live — the **column may say live**; the badge also says Live, and here they agree) and one `lead_forms` row (`external_form_id = randomToken()`, `origins: []`, `mapping: {}`) if missing. Audit one `integration.connect_started`.
2. The snippet step shows:

```html
<script src="{APP_URL}/forms.js" data-key="{key}" async></script>
```

`APP_URL` is the web origin. The script reads `document.currentScript.src` to find that origin, so the pasted tag does not hard-code a host inside `forms.js`. It does not take a form id. `async` is safe: the script binds every form immediately, again on `DOMContentLoaded`, and when a form is inserted later. It always reads `utm_*`, `gclid` and `fbclid` from the page URL.

3. The user types origins (`https://clinic.example` — the URL parser's origin, default port omitted) and saves. At least one is required. `https` only, except `http` when `APP_ENV=local`. Audit `form.origins_saved`. The integration flips to `status: connected` when the saved list is non-empty. Empty is impossible on this route (`min(1)`).
4. Rotate replaces `external_form_id`, keeps origins and mapping, audit `form.key_rotated`. The old key then takes the unknown-key path (step 6). One row, not a second form.
5. `forms.js` on the customer's page: for each `form` (the form's own id is not checked), add a honeypot `<input name="sharkx_hp" data-sharkx-hp="1" tabindex="-1" autocomplete="off" aria-hidden="true">` positioned off-screen with **inline style in the customer's page** (that file is not our Tailwind; physical CSS there is allowed and does not enter `web/src`). The name is one a customer's form will not already use. The snippet never reads or drops a page-owned field, including a real `company_website`. On submit, collect fields, read `utm_*`, `gclid`, `fbclid` from the page URL, POST `text/plain` JSON to `{scriptOrigin}/api/forms/{key}`, and **do not** `preventDefault` (the customer's own action still runs). Fire and forget.
6. Web `POST /api/forms/:key`:
   - OPTIONS: `204`, `Access-Control-Allow-Origin` echoes the request `Origin` if it is an origin, `Allow-Methods: POST`, `Allow-Headers: content-type`, `Max-Age: 600`, `Vary: Origin`, no credentials. This echo is not the allowlist. The body is empty, so a foreign page learns nothing.
   - POST: read at most 32 KiB. Larger, unreadable, or non-JSON → **204** and stop. Forward the parsed JSON to the api with `x-internal-token`, `x-client-ip` from `clientIp()` (last `x-forwarded-for` hop, already the rule), and `x-request-id`. Whatever the api returns, including 404, 422 and 500, the browser gets **204 empty**. On a 500, `reportError` with `{ route: 'forms' }` and no key, no body.
7. Api, in order, each rejection returns `{ ok: true }` without a lead:
   - Rate-limit the IP (`formIp`, 30/min) **before** the key lookup, inside `withSystem(null)`.
   - Look up `lead_forms` by `external_form_id` with `withSystem(null)`. Unknown key → stop. Do not log the key. The route template in the log is `/forms/:key`, not the value (the http plugin already logs `routeOptions.url`).
   - Rate-limit the key (`formKey`, 60/min).
   - `Origin` header must equal one stored origin, byte for byte. Missing or different → stop. Do not fall back to `Referer`.
   - Body field `sharkx_hp` non-empty → stop (honeypot). Count it against the rate limit (already counted). A field named `company_website` is an ordinary answer. `last_data_at` is updated in the same transaction as the lead.
   - Ignore any client `isTest`. Cap 40 fields, each value ≤ 2000 chars, strip NULs.
   - `withSystem(projectId)` → `ingestLead({ source: 'website', formId: key, externalId: sha256 of the raw JSON, answers, attribution, receivedAt: now })`. `externalId` makes a double submit idempotent.
   - On `created` or `merged`, set `integrations.last_data_at` in that same transaction.
8. Stored answers are plain text. React escapes them (`UserText`). The response never echoes them.

`ingestLead` mapping: a question named in `lead_forms.mapping` becomes name, phone, email, notes, ignore, or custom. Questions with no mapping stay in `answers`. The website wizard does not edit that mapping this pass (defaults `{}`). A later adapter can call the existing `PUT /lead-forms/:id/mapping`.

### 6.2 CSV

1. Connect opens the wizard: upload, then mapping. `startConnect('csv')` ensures an `integrations` row (`not_connected` until the first import finishes, then `connected`). One `integration.connect_started`.
2. The browser sends the file bytes to a Server Action, which posts `text/csv` to the api. The browser does not parse.
3. `parse.ts`:
   - UTF-8. Strip a leading EF BB BF.
   - Delimiter: on the header line, count `;` and `,` **outside quotes**. More semicolons → `;`, otherwise `,`.
   - RFC 4180 quotes, `""` escape, newlines inside quotes.
   - Header required. Trim headers. Reject duplicate headers (`VALIDATION`).
   - Skip empty data lines.
   - 10_001st data row → throw **before** any insert.
   - Cell ≤ 2000 chars, ≤ 50 columns.
   - Arabic stays Unicode. Do not transliterate.
   - A cell that starts with `=`, `+`, `-`, `@` or a tab is stored as text. Nothing executes it. The summary never prints it. The leads **export** already guards formulas in `csvField`; do not build a second writer.
4. Auto-match the header (trim, case-fold) against: name (`name`, `full name`, `full_name`, `الاسم`), phone (`phone`, `mobile`, `tel`, `whatsapp`, `هاتف`, `جوال`), email (`email`, `e-mail`, `mail`), notes (`note`, `notes`, `message`, `comment`). Anything else → `custom`. The user confirms in `MappingStep`.
5. Insert `csv_imports` (`staged`) and audit `csv.staged`. Return headers, first-row sample, suggestion, count. The sample **is** cell text (the user is looking at their own file). It is not logged.
6. Start stores `mapping`, sets `running`, enqueues `csv.import` with `singletonKey = uploadId` (one hour), audit `csv.import_started`. Enqueue **after** commit.
7. Worker, one row at a time, each its own `withSystem(projectId)` transaction together with the cursor:
   - Normalise phone and email the same way `ingestLead` does (call `normalisePhone` / `normaliseEmail`). Neither valid → skip, reason `no_contact`, no `ingestLead`.
   - Else `ingestLeadTx` with `source: 'csv'`, `externalId: csv:<uploadId>:<rowIndex>` (1-based), `answers` from the header map, `receivedAt` now. **Do not call `afterCommit`.** A 10_000-row file must not write 10_000 bell rows. The leads are on the board; the wizard shows the summary.
   - `created` / `merged` / both false (`already`) come from the result. Add that to `summary` and set `cursor` in the **same** transaction as the lead. A crash retries the row: `ingestLead` returns `already`, and the summary is not incremented again because the cursor did not move.
   - Two rows with the same phone: the second **merges** (ingest's contact match). That is the dedupe. Count it in `merged`, not `skipped`.
8. When `cursor === rowCount`, set `done`, `finished_at`, and `integrations.last_data_at` if `created + merged > 0`. The wizard polls `GET` the summary every 2s while open, via `useAutoRefresh`, and stops when `done` or `failed`. Show three figures: created, merged, skipped. `already` stays in the JSON for tests and is not a fourth tile.
9. `retryLimit` stays 0 (ARCHITECTURE: "none"). Idempotency is for a double delivery or a retry someone later turns on, not for an automatic second run. A `running` row older than a day is pruned (§3.1); leads already written remain.

### 6.3 Hub, wizard, reconnect

Registry (`hub/registry.ts`), fixed order used as the tie-break:

| Platform | release (badge) | Steps | Connect |
|---|---|---|---|
| `whatsapp` | `fixture` | `qr` | Enabled when Meta env is set; otherwise disabled, `reasonKey: awaiting`. Copy already in `integrations.whatsapp.awaiting` |
| `meta` | `awaiting` | `oauth` (not opened) | Disabled |
| `google` | `awaiting` | `oauth` | Disabled. YouTube lead forms are this card's description, not a ninth card |
| `tiktok` | `awaiting` | `oauth` | Disabled |
| `linkedin` | `awaiting` | `oauth` | Disabled |
| `snapchat` | `awaiting` | `oauth` | Disabled |
| `website` | `live` | `snippet` | Enabled |
| `csv` | `live` | `upload`, `mapping` | Enabled |

Badge text: Live / Awaiting access; `fixture` shows as a **Test mode** ribbon on the card (changed 2026-12-02, F3b; the registry values are unchanged). **WhatsApp stays `release: fixture` even after a successful connect** (its card is currently behind the "Under development" mask, so it shows no ribbon), including when `integrations.mode` is `live`. Do not "fix" the badge to follow the column. Do not claim a live Meta, Google, TikTok, LinkedIn or Snapchat check. Health (`status`) **does** come from the row: no row → `not_connected`; WhatsApp connect sets `connected`. F14a is what later moves a row to `needs_attention` or `broken`. This pass only displays the column.

Sort the per-client grid: `broken`, `needs_attention`, `not_connected`, `connected`, then the table order above. The spec's "broken first" wins over the mockup's fixed order. The tie-break keeps the grid stable.

Card: platform icon, name, health chip, badge, account label, last lead (`last_data_at`, or nothing), note. One button: Connect (red) when `not_connected`; Reconnect (red) when `broken` or `needs_attention`; Reconnect (secondary) when `connected`. Disabled secondary when `!connectEnabled`, label from `reasonKey`. Footer line, not a toast: connecting needs a role on the platform itself. That sentence is static. Nothing in this pass calls Meta or Google to check the role.

Reconnect is `startConnect` again. It does not delete tokens or numbers.

Wizard shell: dialog, step index, Back, one red button (Continue, or Connect on the last step). OAuth step (fixture and the disabled cards' descriptor only): a Close/deny result returns to step 0. The component test dispatches that; no window is opened against a real platform. Select step: checkboxes from its `choices` prop. Mapping step: `MappingStep`. QR step: `WhatsAppConnect` with the page's nonce. Snippet and upload: §6.1 and §6.2.

`isMetaPath` stays exact. The SDK loads only when the QR step mounts, because that is when `WhatsAppConnect` mounts. The CSP on the integrations page is already the least set F3a trimmed to.

Connections (agency, staff): rows of every client's eight platforms. Default filter `needs` = `broken` + `needs_attention`. `all` adds the rest, still broken first. Open links to `/p/{id}/integrations`. No token, no form key. `agency.read`.

### 6.4 Bell

`GET /notifications` returns the caller's rows only (`user_id = session.userId`), newest 30, plus `unread` (the full unread count, not just the page). Optional `projectId` limits both to that client; a client passing another id gets 404 from `can` — use `self` plus a service check: if `projectId` is set and the caller is a client and it is not their project, 404.

Kind filter:

- Client: `connection_issue`, `new_lead`, `new_message` only. Drop `task_due`, `no_reply`, `client_marked` in the query, not only in the UI.
- Staff: all kinds. `task_due` and `connection_issue` render if a row exists. This pass writes neither (F8b, F14a). `new_lead` already exists (ingest). `new_message` appears when F3b writes it.

`title` is built in the service from the kind, the project name, and — for `new_lead` only — the lead's name and source **if** `lead.read` would allow it (it does, for every role on that project). No phone, no message text. A missing lead → the kind's generic sentence.

Mark read: all unread for this user, or for one project. One `notification.read`. Idempotent (marking zero is still one audit row, `count: 0`, same as assign's no-op).

Polling: `Bell` calls `useAutoRefresh({ intervalMs: 30_000, onRefresh })`. `onRefresh` fetches `/api/notifications` (the BFF), same-origin, session cookie. Not `/api/events`. Leads keep their own 5s refresh. The bell does not get faster on the inbox.

### 6.5 Stages and the board

Create appends `position = max + 1`. Cap 20 stages (`VALIDATION`). Rename and create use `lower(name)`.

Reorder: body `ids` must be **exactly** the project's stage ids. One transaction: `UPDATE … SET position = -position`, then set `1..n` in the given order. The negative step is what makes the new unique constraint survivable. One `stage.reordered`.

Delete, one transaction:

- Lock the stage rows of the project (`SELECT … FOR UPDATE`).
- If it is the only stage → `CONFLICT last_stage`. No delete.
- If any lead points at it and `moveTo` is missing or not a **different** stage of this project → `VALIDATION move_to_required`.
- `UPDATE leads SET stage_id = moveTo` (status, owner, everything else untouched).
- One `lead_events` row per moved lead: `kind: 'stage_changed'`, `data: { fromStageId, toStageId, fromName, toName, via: 'stage_deleted' }`, `actorKind` from the session (`user`, never `client` — clients cannot call this).
- Delete the stage.
- One audit `stage.deleted`. Do **not** write `lead.stage_changed` per lead.
- `emitChange('lead', projectId, leadId)` per moved lead, same transaction.

Kanban move `POST …/leads/:id/stage`:

- `withTenant`. `SELECT` the lead `FOR UPDATE`.
- `to` must be a stage of this project.
- Set **only** `stage_id`.
- If `from === to`: no event, audit `lead.stage_changed` with `changed: false` (the route promised one row).
- Else one event `stage_changed` without `via`, one audit `changed: true`, one `emitChange('lead')`.
- Two users: each transaction reads the committed `from`. Both events land. The later commit is the lead's stage. Status never changes.

Board: columns in `position` order, cards newest first, 50 per column, `total` for the "+N more" line. Card fields: name, campaign, status, owner. Click goes to the existing lead drawer. The move control does not navigate.

Drag (no package):

- Pointer: pointerdown on the card's grip, pointermove, pointerup over a column calls the move action. A 4px threshold so a click still opens the lead.
- Keyboard: each card is a button. A "Move to" menu lists the other stages. Enter chooses. Arrow keys move **focus** along the board: the key toward the next position is `ArrowRight` when `dir=ltr` and `ArrowLeft` when `dir=rtl`.
- `aria-live="polite"`: "Moved to {stage}. Status unchanged."
- Columns are `flex-direction: row` on an element that inherits `dir`. In RTL, position 1 is on the right. No `flex-row-reverse`, no `ml-` / `left-`.

Client: `pipeline.manage` and `lead.update` are staff-only, so the routes return 403 (404 if the project is not theirs). The service calls `can()` again and returns before selecting names. `withTenant` plus `client_access: none` returns zero stage rows even if both checks were skipped. `boardResponse` is not part of any client lead DTO. `clientLeadKeys` stays without `stage` / `stageId`. The client nav has no Pipeline and no Settings.

---

## 7. Security design

Public form, in one place:

| Attack | What happens |
|---|---|
| Posted straight at the api, no internal token | 404. The token hook runs because the route is `anon`, not `public` |
| Spoofed `x-client-ip` on that direct call | Ignored. The header is copied onto `req.sx.ip` only after the token matches |
| Spoofed `Origin` from curl | The allowlist is a browser control. A non-browser that knows the key can set `Origin`. The key is in the customer's HTML. The IP limit (30/min) and the key limit (60/min) are the volume cap. Both return the same `{ ok: true }` / browser 204 |
| Wrong origin, honeypot, unknown key, bad JSON | No lead, no audit, same response as success |
| Oversized body | Web stops at 32 KiB and returns 204. Api text is not used for the form (JSON, and the web never forwards a huge body) |
| Rate-limit bypass via the first `x-forwarded-for` hop | `clientIp()` uses the **last** hop. The api trusts that value only behind the token |
| XSS in an answer | Stored as text, rendered as text, not reflected in the 204 |
| CSV formula | Stored as text. Summary has reason codes and row numbers. Export path stays `csvField` |
| Key in a log line | Forbidden. Not in audit meta, not in `error_log`, not in the alert. Route log uses the template |
| `csv_imports.rows` | `client_access none`. No response schema includes `rows`. Maintenance deletes them |
| Client opens stages, the board, or stage names | 403 at the route, `can()` in the service, RLS `none`, and no client DTO. Three checks, tests for each path that has a route |
| Client bell | Own rows only (service filter, not only RLS — staff RLS can see every row, so the service filter is what keeps a manager from reading a colleague's bell). Kinds limited as §6.4 |
| Tokens | Untouched. The hub never selects `integration_tokens` |
| Mark read / stage delete / import | `can()` then exactly one audit row (website start included, after §5's correction) |

`POST /forms/:key` success still produces the ingest audit (`lead.created` or `lead.merged`). That is the one row for that mutation.

---

## 8. i18n (English only; AR/FR at the D18 batch)

New module `pipeline` → `messages/en/pipeline.json`, registered in both arrays in `request.ts`. Keys (the implementer writes the sentences; these are the paths):

- `pipeline.board.*` — title, hint ("Moving a lead does not change its qualification"), empty column, more (`+{count} more`), moved (`Moved to {stage}. Status unchanged.`), moveTo, drag
- `pipeline.stages.*` — title, hint ("Stages are internal. Clients never see them."), add, rename, delete, deleteTitle, moveLeads, lastStage, nameTaken
- `pipeline.timeline.stage_changed` — in `messages/en/leads.json` under `timeline`, not a new module (`Moved from {from} to {to}`)

`messages/en/integrations.json` (module already registered) grows `hub`, `wizard`, `reasons`, `connections`, `website`, `csv`. Reuse `whatsapp.*`. Badge strings: `release.live`, `release.fixture`, `release.awaiting`. Health strings match the four `healthState` values. `reasons.platform_role` is the sentence in §5.1. `reasons.awaiting` is "Awaiting platform access."

`messages/en/shell.json`: `bell.label`, `bell.empty`, `bell.markAll`, and one line per kind the bell can show (`bell.kind.new_lead` takes `{name}` and `{source}`).

`messages/en/projects.json` or the settings catalog, whichever `tab.*` already uses: `tab.stages`. Check the existing `labelKey: 'tab.clientUsers'` namespace before adding a second.

Logical CSS only in `web/src`. The snippet's off-screen honeypot is in `public/forms.js`, not in a React component.

Brand, applied to the new screens and nowhere new invented:

- Light page, red `#e70101` and black `#1c0f0f`, cards radius 16, buttons 12, red table header on Connections and the mapping step (the mapping table already does this).
- One red button per **card** when the card needs a primary (Connect, or Reconnect when unhealthy). A healthy card's Reconnect is secondary. The wizard has one red button. Disabled awaiting cards are not red.
- No gradient, no emoji, no dark surface. SVG icons only.
- Hub is not a KPI strip. The CSV summary is three figures (created, merged, skipped), under the six-tile cap.

---

## 9. Test plan

Fixture-first. No test calls Meta, Google, TikTok, LinkedIn or Snapchat.

### 9.1 From the three specs

- Snippet fixtures: valid (lead + UTM + gclid + fbclid, `source: website`), honeypot (no lead), wrong origin (no lead), burst (31st from one IP in the window: no lead). Browser-facing test hits the **web** handler with a mocked api only if the web test harness exists; otherwise `app.inject` the api and assert the constant `{ ok: true }` **and** the lead table. Add a web unit test that the route function returns 204 for a 200, a 404 and a 500 from the api.
- CSV fixtures: duplicates in one file → created 1, merged 1; Arabic name stored; BOM + `;` headers match; a row with neither phone nor email skipped `no_contact`; 10_001 refused and `csv_imports` stays empty.
- Wizard component: `all-steps.json` renders oauth, select, mapping, qr, snippet, upload. OAuth "closed" resets to step 0. QR step's output contains `WhatsAppConnect`'s button label (the component is mounted, not reimplemented).
- Hub sort: a fixture with one `broken` and one `connected` lists broken first. Badges: website `live`, whatsapp `fixture`, tiktok `awaiting`, from the registry, with the WhatsApp **row** seeded `mode = live` so the test fails if someone reads the column.
- Stage CRUD: delete moves leads and writes one audit `stage.deleted` and one `stage_changed` event per lead; the last stage returns `last_stage` and the row remains; reorder of two stages ends with unique positions.
- Kanban move: one `stage_changed` event, one `lead.stage_changed` audit, `status` unchanged. A second move of the same lead (different stage) writes a second event whose `from` is the first move's `to`.
- Client user: `GET /projects/:id/stages`, `GET …/pipeline`, `POST …/leads/:id/stage` are 403, and the body does not contain the fixture stage name. Client lead detail JSON still has no `stage` key (`clientLeadKeys`). RLS: client `select` on `pipeline_stages` is empty.

### 9.2 This plan adds

- Parser unit tests with no database (BOM, quotes, Arabic, semicolon, 10_001, duplicate headers).
- Job idempotency: run the handler, mark row 0 ingested, set `cursor` back to 0, run again → `summary.created` does not grow (`already` does, or the cursor transaction means the second run starts at 0 and the ingest returns already — assert the lead count is 1).
- `singletonKey`: two starts enqueue one job.
- Form: unknown key, missing Origin, origin not in the list, honeypot, and a second post with the same body (`externalId` hash) create one lead.
- Direct `POST /forms/:key` without `x-internal-token` is 404.
- `withSystem(null)` can read `lead_forms`; a client cannot read `csv_imports`.
- Bell: a client does not receive a `task_due` row seeded for them; a manager does. User A does not see user B's row. Mark read writes one audit.
- `route-actions` / `guard` / `negative`: new session routes are picked up because they go through `defineRoute`. Add a case per new route in `r1-route-isolation.test.ts` (it asserts every `routeSpecs` key was requested).
- `nav/routes.test.ts`: `connections` in the matrix (staff, not client); `isProject` treats it as agency. `visibleNav` expectations gain `integrations` and `connections` in the F14b commit, and `pipeline` in the F8a commit. Update them in the same commit as `READY` or the suite fails.
- `structure.test.ts` (web): new pages call `guardRoute` with their own key. A ready item has a page — flip `READY` only in the commit that adds the page.
- RLS structure length 20. Isolation factory for `csv_imports`.
- Catalog test: every new `t('…')` exists in `messages/en`. No AR/FR files.
- Security test: `isMetaPath` still false for `/p/id/integrations/extra` and true for the page itself. Unchanged file; the existing test is the guard. Do not edit it except if a new path is added — it must not be.

### 9.3 Manual checklist

- [ ] Integrations page, desktop: eight cards, broken first, authentic icons, one red button on an unconnected website card, WhatsApp secondary Reconnect when connected, TikTok disabled.
- [ ] Open WhatsApp wizard: QR step shows the existing button; cancel returns to the hub; CSP console has no new Facebook violations and other pages stay strict.
- [ ] Paste the snippet on a local `http` page whose origin was saved: a submit creates a lead with UTM. A second origin does not. Fill the honeypot: no lead. The form's own submit still runs.
- [ ] CSV: a 3-row file with `;`, a BOM, an Arabic name, a duplicate phone, and a row with no phone or email. Summary 1 / 1 / 1. No file left in `csv_imports.rows` after the prune test, and the summary endpoint never returns a cell.
- [ ] Connections: Needs attention vs All; Open lands on that client's hub. Client user gets not-found on `/connections`.
- [ ] Bell: unread dot, list, mark all clears it. Client session does not show a task reminder seeded in the database. Polls without a call to `/api/events` (network panel).
- [ ] Stages: add, rename, reorder, delete onto another stage, refuse the last stage. Board drag with a mouse. Keyboard "Move to". RTL: first stage on the right, ArrowLeft moves toward the next stage. Status chip unchanged after a move. Timeline shows the move.
- [ ] Client user: no Pipeline nav, no stages tab, hub still connects website. Lead drawer has no stage line.
- [ ] 360px and a desktop width on the hub and the board (horizontal scroll on the board, no overflow on the cards).

---

## 10. Risks and open questions

No open question blocks the pass. Risks the implementer should not "solve" by widening scope:

| Risk | Why it is accepted |
|---|---|
| A non-browser that copied the form key can spoof `Origin` | The key is already in HTML. IP and key rate limits bound it. Do not add a captcha |
| `integrations.mode` says `live` after WhatsApp connect while the badge says Fixture-verified | F3a wrote the column and a test locks it. The badge is the registry. F14a is the promotion path |
| CSV of 10_000 rows holds the project lock inside each `ingestLeadTx` (the project row is locked per ingest) | Serial by design (F4a). The request returns when the job is queued, not when it finishes. Do not batch into one transaction or a crash rewrites the whole file |
| 10_000 `lead.created` audits and `change_feed` rows | The ingest contract. `quiet` was rejected so we do not fork ingest. The bell is the only thing skipped (`afterCommit`) |
| `running` import dies with the worker | `retryLimit` stays 0. Leads already committed stay. The user imports again; `external_id` stops doubles |
| Delete of a stage with thousands of leads writes that many `lead_events` and `change_feed` rows in one transaction | Acceptable at pilot size. Do not move it to a job in this pass |
| `route-actions.test.ts` does not notice function actions that include the client role | Existing leads routes rely on that. New `integration.manage` routes must use a function action. Do not "fix" the test by banning client connects |
| Platform-role copy is untested against a real refusal | No adapter returns `platform_role` until that platform is built. The string exists so the wizard does not grow a second error path later |
| Simple Icons paths inlined | CC0 shapes, a handful of paths, no dependency. Do not add the `simple-icons` package |
| Default stages include Won and Lost | Stage names, not lead statuses. Leave `DEFAULT_STAGES` alone |

---

## 11. Build order

One implementer. Each step is its own commit. `node scripts/verify.mjs` before every push. `git pull --rebase` before each migration. Tracker (one command, when the step says so — not after every edit):

`node scripts/track.js <id> --status <s> --pct <n> --note "<max 10 words>"`

| Step | Commit | Tick |
|---|---|---|
| T0 | `contracts: hub, forms, csv, pipeline, notifications; audit actions` + sync. Tell both devs first (§13) | Both apps typecheck. Copy matches |
| — | `track.js F7.1 --status now --pct 0 --note "form route started"` | |
| T1 | `F7: form key, origins, csv_imports` (schema + migration `0006` after rebase, RLS policies appended before push, access map, isolation) | RLS suite green, including the key-lookup policy |
| T2 | `F7: public form accept` (rate limit, route, `routes/forms.ts`, `app.ts`) | Fixtures: valid, spam, wrong origin, burst. Unknown key stores nothing. `track.js F7.2 --status now --pct 80 --note "spam guard covered by fixtures"` |
| T3 | `F7: csv parse, stage, import job` (handler, maintenance prune, `bodyLimit` on `defineRoute`). Tell Alex: `route.ts`, `registry.ts`, `maintenance.ts`, `rate-limit` if not already told | Parser tests. 10_001 stores nothing. Summary counts. Idempotent replay. `track.js F7.3 --status now --pct 50 --note "csv job covered by fixtures"` |
| — | `track.js F14.2 --status now --pct 0 --note "hub registry started"` | |
| T4 | `F14b: adapter registry, wizard routes, bell routes` (no migration). Notifications routes live in John's module — tell him | Hub order test. Client bell filter. `startConnect` one audit. Awaiting platforms stay disabled and write no token row |
| T5 | `F14b: hub, wizard shell, connections, replace the integrations page, nav` (READY `integrations` + `connections` in this commit). `WhatsAppConnect` mounted as the qr step, file unchanged. CSP file unchanged | Wizard renders every step kind from the fixture. Client can open the hub. `track.js F14.2 --pct 80 --note "hub cards sorted broken first"`. `track.js F14.6 --status now --pct 80 --note "wizard renders every step kind"`. `track.js F14.3 --pct 80 --note "reconnect only; test lead is cut"` (PRD hides Send test lead; do not build it) |
| T6 | `F14b: bell in the top bar` (John's `topbar.tsx` and `shell.json`) | Mark-read one audit. 30s poll hits `/api/notifications` only. `track.js F14.4 --pct 80 --note "bell polls notifications"` — not done: F14a still owns `/api/events` |
| T7 | `F7: snippet and csv steps inside the wizard` (`forms.js`, web route, step components) | Web route returns 204, snippet step prints `data-key`. `track.js F7.1 --status done --pct 100 --note "snippet posts through the web route"`, then F7.2 and F7.3 to done at 100 |
| — | `track.js F8.1 --status now --pct 0 --note "stage crud started"` | |
| T8 | `F8a: stage position unique` (migration `0007` after rebase) | RLS still green (no new table) |
| T9 | `F8a: stage and board routes` | CRUD + reassignment + double move + client 403. `track.js F8.1 --pct 80` |
| T10 | `F8a: settings tab and kanban` (READY `pipeline` in this commit, `request.ts`, timeline sentence) | Keyboard move and RTL covered by a component test (dir, live region, status untouched). `track.js F8.1 F8.2 --status done --pct 100` |
| T11 | `docs: F7 F14b F8a contracts and routes` | CONTRACTS.md change line + §6 form route note. ARCHITECTURE §5 prune line, §7 website URL. This plan stays. F7 / F14b / F8a specs: tick nothing by hand; the tracker commands above are the status |

T7 stays after T5 because the steps need the shell. T3 stays before T4 so the registry imports `websiteDescriptor` and `csvDescriptor` instead of stubs. T8–T10 stay last so `0007` is generated after `0006` is on `master`. Do not generate both migrations on the same unpushed tree.

STATUS ids used above (do not invent others): F7.1 snippet and public form, F7.2 spam guard, F7.3 CSV, F14.2 hub cards, F14.3 reconnect (the "test lead" half is cut by the PRD), F14.4 bell only in this pass (the events endpoint stays F14a, so F14.4 stays at 80), F14.6 generic wizard. F14.6 reaches done in T7 once the website and CSV steps are real, not only the fixture shell: `track.js F14.6 --status done --pct 100 --note "wizard runs website and csv"`.

---

## 12. Shared files, who edits them, in which step

| File | Owner today | Edited in | What |
|---|---|---|---|
| `api/src/contracts/**`, `web/src/contracts/**` (generated) | shared | T0 | §2. Tell both before push |
| `docs/specs/CONTRACTS.md`, `docs/ARCHITECTURE.md` | shared | T11 | The change line and the two corrections |
| `api/src/db/schema/index.ts` | shared, append-only | T1 | Export csv schema |
| `api/src/modules/leads/schema.ts` | John | T1 | `origins` |
| `api/src/app.ts` | Alex | T2, T3, T4, T9 | Register plugins. One registration per commit |
| `api/src/lib/http/route.ts` | Alex | T3 | `bodyLimit` |
| `api/src/lib/rate-limit/index.ts` | Alex | T2 | Form rules |
| `api/src/worker/registry.ts` | Alex | T3 | Handler |
| `api/src/worker/jobs/maintenance.ts` | Alex | T3 | Prune |
| `api/src/modules/notifications/**` | John (notify); schema from F1b | T4 | Read routes. F14b's spec names this path; it is still John's module |
| `api/src/modules/leads/index.ts` | John | T3 | Comment only: the csv job may call `ingestLeadTx` and skip `afterCommit`. No signature change |
| `web/src/lib/i18n/request.ts` | John | T10 | `'pipeline'` |
| `web/src/lib/nav/config.ts`, `routes.ts`, `routes.test.ts` | John | T5, T10 | Connections + ready flags |
| `web/src/lib/nav/structure.test.ts` | John | T5, T10 | Passes if the page and `READY` land together |
| `web/src/lib/settings/tabs.ts` | John | T10 | Stages tab |
| `web/src/components/shell/topbar.tsx`, `messages/en/shell.json` | John | T6 | Bell |
| `web/src/components/leads/timeline.tsx`, `messages/en/leads.json` | John | T10 | `stage_changed` |
| `web/src/components/integrations/whatsapp-connect.tsx` | Alex | — | Not edited |
| `web/src/lib/security.ts`, `web/src/proxy.ts` | Alex | — | Not edited |
| `web/src/lib/csv.ts` | John | — | Not edited (export writer) |
| `api/tests/http/r1-route-isolation.test.ts` | shared | the commit that adds each route | One request per new route |
| `api/tests/helpers/access.ts`, `tests/rls/*` | Alex | T1 | `csv_imports` |

---

## 13. Tell before push

**Before T0 (both John and Alex):** new contract files `hub.ts`, `forms.ts`, `csv.ts`, `pipeline.ts`, `notifications.ts`; the audit actions in §2.7; `POST /forms/:key` is `anon` behind the web 204; `csv.import` payload unchanged; no version bump.

**Tell Alex (his files, if the implementer is not him) before the commit that touches them:** `app.ts` (T2, T3, T4, T9), `lib/http/route.ts` (T3), `lib/rate-limit` (T2), `worker/registry.ts` and `maintenance.ts` (T3), `db/schema/index.ts` (T1), RLS tests (T1). WhatsApp service and CSP are deliberately not in the diff.

**Tell John (his files, if the implementer is not him) before the commit that touches them:** `leads/schema.ts` (T1), `notifications` routes (T4), `leads/index.ts` comment and the csv job calling `ingestLeadTx` (T3), `request.ts` (T10), nav (T5, T10), `settings/tabs.ts` (T10), `topbar.tsx` and `shell.json` (T6), `timeline.tsx` and `leads.json` (T10).

A file in §12 with an owner who is not the person pushing is a tell, even when this plan asked for the edit.

---

## 14. Sources

- Specs: `docs/specs/F7-website-csv.md`, `F14b-hub-ui.md`, `F8a-stages-kanban.md`, `F14a-health-events.md` (events and health are out of this pass), `CONTRACTS.md` §4–§6, `ORDER.md` Phase 3–4, `docs/PRD.md` F7, F8, F14, `docs/ARCHITECTURE.md` §3–§8, §10.
- Format: `docs/specs/F3a-technical-plan.md`.
- Code checked while writing this: `api/src/modules/leads/{ingest,forms,mapping,schema,routes,projection}.ts`, `api/src/modules/notifications/{service,schema,index}.ts`, `api/src/modules/integrations/hub/schema.ts`, `api/src/modules/pipeline/schema.ts`, `api/src/modules/projects/create.ts` (`DEFAULT_STAGES`), `api/src/modules/whatsapp/service.ts` (writes `mode: live`), `api/src/app.ts`, `api/src/lib/http/{route,plugin}.ts`, `api/src/lib/{rate-limit,queue}/`, `api/src/worker/{registry,jobs/maintenance}.ts`, `api/src/contracts/{functions,jobs,audit,common,session,leads}.ts`, `api/src/db/migrations/0002_roles_rls.sql` and `0005_f3a_wa_routing_keys.sql`, `api/tests/rls/structure.test.ts`, `api/tests/http/{r1-route-isolation,guard,route-actions}.test.ts`, `web/src/components/{mapping/mapping-step,integrations/whatsapp-connect,shell/topbar,leads/timeline}.tsx`, `web/src/lib/{nav/config,nav/routes,settings/tabs,i18n/request,security,csv,use-auto-refresh}.ts`, `web/src/proxy.ts`, `web/src/app/[locale]/(app)/p/[projectId]/integrations/page.tsx`.
- Mockup (look only): `docs/inputs/sharkx-crm-mockup.html` `viewIntegrations`, `wizSteps`, `viewConnections`, `viewPipeline`, `NOTIFS`, the bell popover, the stage editor. The drag handler there is HTML5 `draggable`; this plan does not copy it (§6.5).
