# CONTRACTS · frozen Day 1

Shared between **Alex (Dev A, Pipes)** and **John (Dev B, Product)** so both build in parallel from Day 1. Mirrored as Zod in `api/src/contracts` (spec F1a); `web/src/contracts` is a generated copy (`node scripts/sync-contracts.mjs`, never edited by hand).
- Layout: `web` (Next.js BFF) calls `api` (Fastify) over HTTP; §4 functions run inside the api (and worker). Each web-facing api endpoint gets a Zod request/response schema in `api/src/contracts`, added by the spec that needs it. Path mapping for specs: CLAUDE.md "Layers and ownership".
- After Day 1: additive changes only (new optional field, new enum value), in a `contracts:` commit that both devs have agreed to. Renames/removals need both devs and an ARCHITECTURE update.
- Change 2026-11-21 (breaking; both devs agree before pushing; one `contracts:` commit): role enum becomes `super_admin|manager|client` (`admin` renamed, `agent` removed); `can()` no longer nests roles; actions changed per §1; `link` removed from `changeKind`; `client_links` table and `/api/portal/*` removed; `contact.read`, `lead.mark`, `qualification.manage`, `integration.test`, `clientuser.manage` added, `link.manage` removed. Scope trim (same commit): `integration.test`, `agency.manage`, `sendTestLead` and the `agency_settings` table removed; `projects.first_reply_minutes` added; export kind `report` dropped. Not pushed yet: regenerate F1b migrations `0001`/`0002` instead of adding a migration.
- Change 2026-11-25 (additive, F2b decision D3): `createProjectRequest.firstUser.name` is optional; the Add-client modal asks only for the email and the service derives the invite name from it.
- Change 2026-11-23 (additive, web plan F2 §5.1): action `agency.read` (staff; Clients home and agency totals); new files `projects.ts`, `leads.ts`, `contacts.ts`, `reports.ts` (web-facing request/response shapes; responses for staff and client carry a `view`, the client shape is the strict `clientLeadKeys` allowlist); `clientChangeKinds` in `common.ts`; `knownAuditActions` += `project.created, project.updated, lead.created, lead.merged, lead.status_changed, lead.assigned, lead.exported, form.mapping_saved`. `projects.business_hours` becomes seven `{ day, open, from, to }` entries (migration 0003, F4a).
- Change 2026-11-25 (additive, F4b decision D8): `leads.ts` adds `projectScope` (`{ projectId }`, the query of `GET /leads/:id` and `GET /contacts/:id`) and `owners` (`{ id, name, active }`) on the staff `leadsPage`; `contacts.ts` adds `contactsQuery` (`projectId, q?, limit`).
- Change 2026-11-26 (UI polish, replaces F4b decision D3 "Show 20 more"): `common.ts` adds `PAGE_SIZES`, `pageNumber` and `pageSize`; `leadsQuery` and `contactsQuery` gain `page` (1-based, default 1) and `limit` becomes the page size, one of 10, 20, 50, 100 (default 20; anything else is `VALIDATION`). `total` stays on both pages. The export is unchanged (whole filtered set).
- Change 2026-11-27 (additive, F3a): `common.ts` adds `waSyncState` (`none|syncing|done|missed`, moved out of `db/schema/enums.ts`, which now reads it from the contract); new `whatsapp.ts` (`metaId`, `waSignupEvent`, `waConnectRequest`, `waNumber`, `waNumbersResponse`, `waConnectResponse`); `knownAuditActions` += `integration.connected` (one row per connect; `entity: integration`; `meta: { platform, numberIds, reconnect }`, no phone numbers or Meta ids). DB (migration 0005): `wa_numbers.phone_number_id` and `waba_id` NOT NULL (`phone_number_id` unique), `wa_numbers.onboarded_at`, `integration_tokens.account_ref` NOT NULL with unique `(integration_id, account_ref)`.
- Change 2026-11-28 (additive, F3b, commit `e983ae5`; tell John before pushing): `waSyncState` adds `declined`. `recordMessage` returns `leadId` nullable — null for a history import and for a business-first chat; only `origin: customer` with no open lead calls `ingestLead`. `origin` is the mode (`customer` live inbound, `app` a message sent from the Business app, `history` backfill). `waNumber` gains `health`, `healthReason`, `needsReconnect`; new strict inbox shapes `waChatSummary`, `waChatMessage`, `waChatsPage`, `waThreadPage` (no owner, stage, notes, wamid or WABA id). `knownAuditActions` += `wa_number.sync_changed`, `wa_number.health_changed` (system actor; meta is ids and from/to/reason, never a phone). `jobs.ts` adds `meta.sweep` (`{}`); `wa.history.sync` keeps optional `cursor`, reserved and unused. Adapter `health` and `refresh` take `{ projectId, integrationId }`. DB (migration 0009): see §3.
- Change 2026-11-29 (additive, F3c): new `inbox.ts` — `inboxChat` (extends `waChatSummary` with `contactPhoneDisplay`, `unreadCount`), `inboxNumber`, `inboxSummary`, `inboxChatsPage`, `inboxThreadPage`, `markChatReadRequest/Response`. Api routes: `GET /projects/:projectId/inbox/summary|chats`, `GET …/chats/:id/messages`, `POST …/chats/:id/read` (`chat.read`, audit `none`). BFF: `POST /api/projects/:projectId/inbox` and `…/more`. `leads.ts` += `leadNote`, `leadNotesResponse`, `addNoteRequest/Response`; routes `GET|POST /leads/:id/notes` (`chat.note`, staff); `knownAuditActions` += `lead.note_added` (meta `{ noteId }` only). DB migration 0011: `wa_conversation_reads` (`client_access write`, own rows).
- Change 2026-12-03 (additive, F13b; tell Alex before pushing): `reports.ts` adds `reportsQuery` (`projectId`, `range` 7|30|90, default 30) and `reportsBreakdown` (`range`, `from`, `to`, `bySource`, `byCampaign`; each row is leads, mql count, sql count, sqlRate). One shape for staff and client. No owner, stage, notes, events, tasks or per-manager data. `overviewResponse` is unchanged. Route: `GET /reports/breakdown` (`report.read`, no audit).
- Change 2026-12-03 (F12 Tier 1): `projects.round_robin` boolean not null default true (migration 0014). Off: a new lead is not assigned and `assign_cursor` stays. The field is not on `projectDetail`.
- Change 2026-12-03 (additive, F12 Tier 1; tell Alex before pushing): new `automation.ts` — `automationSettings` / `automationSettingsResponse` / `saveAutomationSettingsRequest` are `{ roundRobin: boolean, firstReplyMinutes: int 1-240 }`. Routes `GET|PATCH /projects/:projectId/automation` (`automation.manage`; PATCH audits `automation.settings_saved` with `{ roundRobin, firstReplyMinutes }`, no phone, message or lead name). `emailTemplate` += `no_reply` (client name and a link; no phone, no message body). `automation.timer` payload is `{ projectId, leadId, since: iso, kind: no_reply|unreviewed, ruleId? }`. The built-in alert sends no `ruleId`. Nothing produces this job yet.
- Change 2026-12-05 (additive, F12 Tier 2; tell Alex before pushing): `notificationKind` += `rule` (staff bell only; not a client kind; migration 0015 `ALTER TYPE`). `knownAuditActions` += `automation.rule_saved` (meta `{ ruleId, enabled, trigger }`, no lead data). `automation.ts` adds `createAutomationRuleRequest`, `patchAutomationRuleRequest`, `automationRule`, `automationRulesResponse`. Triggers: `new_lead` (`conditions.sources`, non-empty unique list), `no_reply` (`conditions.minutes` 1–240), `status_changed` (`conditions.status`), `unreviewed` (`conditions.hours` 1–168). Exactly one action: `assign`, `notify` (bell only), `create_task` (`title`), or `move_stage` (`stageId`). A patch is either `{ enabled }` or the full create body. Routes `GET|POST /projects/:projectId/automation/rules`, `PATCH /projects/:projectId/automation/rules/:ruleId` (`automation.manage`).
- Change 2026-12-13 (additive, R5): `projects.ts` adds `website` (https origin only, dotted host, no IP or credentials), `createProjectRequest.website?`, `projectDetail.website`, `projectOption.hasFavicon` and `faviconAt`, `updateProjectWebsiteRequest`, `projectFaviconResponse`, `deleteProjectRequest`, `deleteProjectResponse`; action `project.delete` (super admin only); `knownAuditActions` += `project.deleted` (meta `{ name }`). DB: `projects.website`, `favicon` (bytea), `favicon_type`, `favicon_at`. Routes: `PATCH /projects/:id/website` (`project.update`, audit one), `GET /projects/:id/favicon` (`project.read`), `DELETE /projects/:id` (`project.delete`, audit one). Web BFF: `GET /api/projects/[projectId]/favicon`.
- Change 2026-12-14 (additive, R6): `createProjectRequest.firstUser` is optional. Absent means create the project and invite nobody. The inner shape `{ email, name? }` is unchanged, so every existing caller stays valid. `{}` or a bad email is still `VALIDATION`; only a missing key means no invite.
- Change 2026-12-15 (additive, L7; tell Alex before pushing): action `lead.delete` (staff); `leads.ts` adds `updateLeadRequest`, `updateLeadResponse`, `deleteLeadRequest`; `knownAuditActions` += `lead.updated, lead.deleted`.
- Notation: `?` = optional, `uuid`, `iso` = ISO-8601 UTC string, `e164` = `+9715…`.

## 1 Session and permissions
- `Session { userId: uuid, role: super_admin|manager|client, projectIds: uuid[], locale: en|ar|fr, stage: active|pending_2fa }`
- `can(session, action, projectId?) → boolean`. Super admin and manager: every project. Client: only `projectIds` (one client). `pending_2fa` → always false.
- There is no per-manager client assignment and none is planned: `projects` has no manager column and `project_members` holds client users only. A manager's `projectIds` is always `[]` and is never consulted for staff.
- Roles do not nest: each action lists its allowed roles (`actionRoles` in `api/src/contracts/session.ts`, replacing `actionMinRole`).
- `can()` lives in the contracts (pure, no imports but types), so web (UX: hide, refuse early) and api (enforcement) run the same table. A client asking about another client's project gets 404, not 403.
- **Contracts 2.0.0** (breaking vs 1.0.0): `role` = super_admin|manager|client; `changeKind` loses `link`; `actionMinRole` replaced by `actionRoles` + `can()`. Additive: `auth.ts` (sign-in, code, reset, invite, user shapes), `audit.ts` (query, entry, page, `knownAuditActions`), `errorBody`, `email`, `password`, `opaqueToken`, `emailTemplate`. Each module appends its own audit actions in an additive `contracts:` commit.

| Action | Super admin | Manager | Client (own client) |
|---|---|---|---|
| project.read, lead.read, lead.mark, lead.export, chat.read, report.read, integration.manage | ✓ | ✓ | ✓ |
| contact.read, lead.update, lead.assign, lead.delete, chat.note, task.manage, pipeline.manage, automation.manage, conversion.manage, qualification.manage, project.update, clientuser.manage, agency.read | ✓ | ✓ | |
| project.create, project.delete, user.manage, audit.read | ✓ | | |

- `lead.mark` = change status MQL/SQL/Not qualified (+ reason); `lead.update` = every other lead edit (stage, details). `chat.note` covers reading and writing internal notes. `integration.manage` = connect, reconnect. `clientuser.manage` = invite/disable client users; `user.manage` = invite/disable managers. `qualification.manage` = MQL/SQL definitions and reasons list (replaces `link.manage`).
- Client-safe projections: responses for the client role never include owner, stage, notes, events or tasks (enforced in services and by RLS, ARCHITECTURE §4).

## 2 Enums
- `source`: meta, google, youtube, tiktok, linkedin, snapchat, website, whatsapp, csv
- `leadStatus`: new, mql, sql, not_qualified
- `health`: connected, needs_attention, broken, not_connected · `mode`: live, fixture, awaiting
- `direction`: in, out · `origin`: customer, app, history · `msgType`: text, image, audio, video, document, sticker, location, other
- `actorKind`: user, client, system (`client` = a user with the client role; actor id = userId) · `conversionState`: pending, sent, retrying, failed, skipped
- `changeKind`: lead, message, task, health, notification (the client role receives lead, message, health, notification only)
- `notificationKind`: new_lead, new_message, no_reply, task_due, connection_issue, client_marked, rule (`rule` is staff-only; a client bell never includes it)

## 3 Tables (base versions created once in F1b; then each owner evolves its own)
Every tenant table has `project_id uuid not null` (RLS). All have `id uuid`, timestamps `timestamptz` UTC.

| Table | Key columns | Owner |
|---|---|---|
| users | email (unique), name, role, pw_hash, locale, status | A |
| sessions | token_hash, user_id, stage, idle_expires_at, expires_at | A |
| auth_tokens | user_id, kind invite/reset/email_code, token_hash, expires_at, attempts, used_at | A |
| project_members | project_id, user_id (unique pair); client users only, one project per client user | A (lib/tenant) |
| audit_log | at, actor_kind, actor_id, project_id?, action, entity, entity_id, meta jsonb (INSERT-only) | A |
| rate_limits, error_log | key/window/count · fingerprint, message, context | A |
| integrations | project_id, platform, status (health), mode, account_label, last_data_at, note | A |
| integration_tokens | integration_id, account_ref (WABA id), enc_value, key_id, expires_at; unique(integration_id, account_ref) | A |
| webhook_events | provider, external_id (unique pair), project_id?, payload jsonb, processed_at, error, claimed_at (lease), swept_at, sweep_count (default 0) | A |
| wa_numbers | project_id, phone_e164 (unique), label, phone_number_id (unique, webhook routing key), waba_id, onboarded_at, sync_state none/syncing/done/missed/declined, sync_pct, health (default connected), health_reason, health_at, sync_contacts_at, sync_history_at, sync_attempt_at, sync_last_chunk_at | A |
| wa_conversations | project_id, number_id, contact_id, last_message_at, last_inbound_at, last_outbound_at | A |
| wa_messages | project_id, conversation_id, wa_message_id (unique), direction, origin, type, text?, ts | A |
| conversion_mappings | project_id, status, meta_event, google_event, enabled | A |
| conversion_events | project_id, lead_id, status, status_seq, platform meta/google, state, attempts, last_error, sent_at; unique(lead_id, status_seq, platform) | A |
| change_feed | id bigserial, project_id, kind, ref_id, at | A |
| projects | name, city, industry, timezone (IANA), business_hours jsonb, first_reply_minutes (default 15), round_robin (boolean, default true), color, created_by | B |
| pipeline_stages | project_id, name, position | B |
| contacts | project_id, name?, phone_e164?, email?; unique(project_id, phone_e164) | B |
| leads | project_id, contact_id, source, external_id?, form_id?, campaign?, answers jsonb, attribution jsonb, status, status_seq, reason?, stage_id, owner_id?, is_test, first_reply_at?; unique(project_id, source, external_id) | B |
| lead_events | project_id, lead_id, kind, data jsonb, actor_kind, actor_id?, at | B |
| lead_forms | project_id, integration_id, external_form_id, name, mapping jsonb, origins text[] | B |
| csv_imports | project_id, status, headers, mapping, rows, cursor, summary, error | B |
| notes, tasks | lead_id, author_id, text · lead_id?, assignee_id, title, due_at, done_at? | B |
| qualification_settings | project_id, mql_definition, sql_definition, reasons text[] | B |
| automation_rules | project_id, trigger, conditions jsonb, actions jsonb, enabled, run_count | B |
| notifications | user_id, project_id, kind, ref_id, read_at? | B |

## 4 Function contracts
- **`ingestLead(input) → { leadId, contactId, created, merged }`** (owner B; called by A adapters inside `withSystem(projectId)`)
  - input: `projectId, source, externalId?, formId?, campaign?, name?, phone?, email?, answers: {question: answer}, attribution?: {fbclid?, gclid?, utm_source?, utm_medium?, utm_campaign?, utm_term?, utm_content?, adId?}, receivedAt: iso, isTest?`
  - Idempotent on `(projectId, source, externalId)`. Writes lead_events, audit_log, change_feed in one transaction.
- **`recordMessage(input) → { messageId, duplicate, leadId }`** (owner A). `leadId` is null for a history import and for a business-first chat. Only `origin: customer` with no open lead calls `ingestLead` (source whatsapp).
  - input: `projectId, numberId, waMessageId, direction, customerPhone: e164, ts: iso, type: msgType, text?, origin` where `origin` is the mode: `customer` (live inbound), `app` (sent from the Business app), `history` (backfill). History never creates a lead.
- **`changeStatus(leadId, to, reason?, by) → statusChanged`** (owner B). `statusChanged = { leadId, projectId, from, to, statusSeq, reason?, by: {kind: actorKind, id?}, at }`. Same transaction: lead_events + audit_log + one `conversion_events` row (state pending) per enabled mapping + change_feed. Not qualified requires `reason`. `by.kind` is `client` when the actor has the client role (id = userId), `user` for staff.
- **`emitChange(kind, projectId, refId)`** (owner A, `lib/tenant`): inserts change_feed in the caller's transaction.
- **`notify({ projectId, userIds | role, kind, refId, email? })`** (owner B, notifications): creates notifications rows; `email` true for alert kinds.
- **Adapter** (`modules/integrations/_shared/adapter.ts`, type `LeadAdapter`; one implementation per platform in `modules/integrations/<platform>`; F9a): `{ platform, release: live|fixture|awaiting, awaitingUntilConfigured? (the hub card reads awaiting while connectEnabled is false; TikTok only), steps: [{ kind: oauth|select|mapping|qr|snippet|upload, labelKey }], connectEnabled(configured), reasonKey, oauth?: { start(session, projectId, cfg) → { integrationId, oauthUrl }, callback(cfg, session, { code?, state?, error? }, log) → CallbackResult }, choices?(projectId, cfg), saveChoices?(session, projectId, ids, cfg), webhookProvider?, processEvent?({ id, payload, projectId }, cfg, log) → { note } | null (null = not this adapter's delivery: the row stays unprocessed), poll?(projectId, integrationId, cfg, log, now?) → { ingested, note }, health?({ projectId, integrationId }, cfg, now?) → { status: health, note? }, refresh?({ projectId, integrationId }, cfg) → { status: health, note? } }`. The hub, the OAuth callback route, the webhook dispatcher and `lead.poll` call the adapter through the registry (`hub/registry.ts`), never by platform name. WhatsApp keeps its own `health` / `refresh` pair. `health` is a database read (worst number, plus token expiry). `refresh` is the platform probe, about once an hour, and it skips when `mode` is not `live` or there is no token. Both take the project id because the integration row is tenant-scoped.
- **Wizard actions** (A, consumed by B's wizard): `startConnect(platform, projectId) → redirectUrl | qrSession`, `listChoices(integrationId) → [{id, label, kind: account|page|form|number}]`, `saveChoices(integrationId, ids[])`. Mapping is saved via B's `saveFormMapping(formId, mapping)`.

## 5 Jobs (pg-boss; producer → consumer owner)
| Job | Payload | Producer | Consumer |
|---|---|---|---|
| webhook.process | { webhookEventId } | webhook routes (A) | A. Skips a row already processed. A retry that pg-boss drops is recovered by `meta.sweep`. |
| wa.history.sync | { numberId, cursor? } | WhatsApp connect, after commit (A) | A. `cursor` is reserved and unused: Meta pushes the chunks after one request. The 24 h limit is on sending that request, not on the chunks finishing. |
| meta.sweep | {} (cron every 5 min) | worker (A) | A. Re-queues unprocessed Meta, Google and TikTok webhook rows (F9a) and watches stalled history syncs. |
| conversion.send | { conversionEventId, projectId } | markLead after commit, and `conversion.sweep` (F11a) | A |
| conversion.sweep | {} (cron every minute) | worker (A) | A. Re-queues pending Meta rows older than 30 s and retrying rows silent for 30 min. |
| integration.health | {} (cron 5 min) | worker (A) | A |
| lead.poll | { integrationId, projectId } | `lead.poll.sweep` (A worker) | B (F9a). Polls one connected integration through its adapter's `poll`. The sweep sends it with `singletonKey = integrationId`, so runs never overlap; ingest is idempotent on `externalId`. |
| lead.poll.sweep | {} (cron every 15 min) | worker (A) | B (F9a). Enqueues one `lead.poll` per integration with status connected or needs_attention, mode not awaiting, whose adapter has `poll`. |
| automation.timer | { projectId, leadId, since: iso, kind: no_reply\|unreviewed, ruleId? } | leads/automation (B) | B |
| task.reminder | { taskId, projectId } | tasks (B) | B |
| email.send | { to, template, locale, data } | any | A |
| csv.import | { projectId, uploadId, mapping } | CSV modal (B UI → A action) | A |
| maintenance | {} (cron daily) | worker (A) | A |

## 6 HTTP routes
- **api public** (owner A): `GET|POST /webhooks/meta` (WhatsApp + Lead Ads; GET = verify-token handshake, POST = `X-Hub-Signature-256` over the raw body, 401 and nothing stored on a bad one; both 404 while the Meta variables are unset) · `POST /webhooks/{google,tiktok,linkedin,snapchat}` · `GET /oauth/:platform/callback` · `GET /health` → `{ status, service, version, checks: { db, queue, integrations }, lastWebhookAt }`
- **api anon, only through web** (owner A): `POST /forms/:key` is `access: anon` (internal token required, so a direct call is 404). The browser posts to web `POST /api/forms/:key`, which always answers 204 and forwards the raw body. Rejections and successes are the same `{ ok: true }` on the api.
- **api internal** (called only by web, user session token forwarded): one route group per module; shapes in `api/src/contracts`. Every non-public route requires `x-internal-token` = `INTERNAL_API_TOKEN` (a wrong or missing token answers 404) and is registered through `defineRoute` with an access level (`anon` | `pending` | `session`), a `can()` action and an `audit` declaration. Web also sends `x-session-token`, `x-client-ip` (trusted only after the token check) and `x-request-id`. Every error is `errorBody` `{ error: { code, details?, retryAfterSec? } }`.
  - Auth (owner A): `POST /auth/login` · `POST /auth/code/verify` · `POST /auth/code/send` · `POST /auth/logout` · `GET|PATCH /me` · `POST /auth/reset/request` · `POST /auth/reset/confirm` · `POST /auth/invite/inspect` (a POST so a raw token never sits in an api URL) · `POST /auth/invite/accept`.
  - Users (owner A, called by John's F2b and F10a screens): `POST /users/invite` (manager: `user.manage`; client user: `clientuser.manage` on its project) · `GET /users?kind=manager|client[&projectId]` · `POST /users/:id/status`.
  - WhatsApp (owner A, F3a; `integration.manage` on the project, so a client user connects its own numbers): `GET /projects/:projectId/whatsapp/numbers` → `waNumbersResponse` · `POST /projects/:projectId/whatsapp/connect` (`waConnectRequest`, one `integration.connected` audit row) → `waConnectResponse`. Failures are `INTEGRATION_ERROR` 502 or `CONFLICT` 409 with `details.reason` ∈ `not_configured, qr_only, code_expired, waba_mismatch, no_number, subscribe_failed, graph_unavailable, number_taken`; the web maps each to a plain-words message (`integrations.whatsapp.reasons.*`). `waHealthReason` includes `disconnected_by_user` (R4: the number was disconnected in the CRM; chats stay).
  - Disconnect (L6, R4): `POST /projects/:projectId/integrations/:platform/disconnect` (`access: session`, `integration.manage`, `audit: one`). Body `{ projectId, numberId? }` and `projectId` must equal the path. `disconnectRequest.numberId` is optional: required for WhatsApp, forbidden on every other platform. `disconnectResponse` keeps `pages` and `forms` and adds optional `numbers` (0 or 1, how many WhatsApp numbers this call marked not connected).
  - Audit (owner A, viewer is F1e by John): `GET /audit` (`audit.read`, super admin only; filters userId, action, projectId, from, to; keyset cursor).
  - Events (owner A, F14a): `GET /events?since=<cursor>` → `{ cursor, refresh, changes: [{ kind, projectId, id }] }` (`self`; RLS-scoped; a client receives only kinds lead, message, health, notification for its own client; `refresh` true means the cursor is older than pruned rows).
- **web BFF** (owner B unless noted): `GET /api/events?since=<cursor>` → `{ cursor, refresh, changes: [{ kind: changeKind, projectId, id }] }` (proxies the api; `refresh` is true when the cursor is older than a pruned gap) · `GET /api/health` (web + api + db) · `GET /api/export/[kind]` (kind: leads; scoped to the caller's role and projects; excludes is_test) · `POST /api/forms/[key]` (always 204; no session) · `GET /api/notifications` (bell poll, 30 s) · `POST /api/projects/[projectId]/csv-imports` (raw CSV text, 5 MiB)

## 7 Errors
`AppError(code, status)`: UNAUTHENTICATED 401, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409, VALIDATION 422, RATE_LIMITED 429, INTEGRATION_ERROR 502, INTERNAL 500. Message keys `errors.<code>` in every locale.

## 8 Fixtures
- `tests/fixtures/<platform>/*.json`: recorded webhook/API payloads (Alex). John's UI uses them before integrations land. Hub, website and CSV fixtures under `web/tests/fixtures/hub` and `api/tests/fixtures` that are not labeled as recordings are hand-built.
- Seed set (John, F4a): mockup's 5 clients, ~64 leads, chats; a super admin, two managers, one client user per client.
