# F3b · Technical plan: WhatsApp history sync, live ingest, linking, number health (F3.3, F3.4, F3.5, F3.8)

Owner: Alex · Written D10 (Sat 28 Nov 2026) · Inputs: CLAUDE.md, [F3b spec](F3b-whatsapp-sync.md), [F3a plan](F3a-technical-plan.md), [F3a setup log](F3a-meta-setup-log.md), PRD F3, ARCHITECTURE §4, §5, §7, §8, CONTRACTS §3–§6, F4a, F14a, F3c, and the repo as of local `master` `7d27050` (12 commits ahead of `origin/master` `4dca941`).
Rules this plan keeps: no new dependency (Node `crypto`, `fetch`, existing `libphonenumber-js`); web (BFF, no DB) → api → service → db; tenant data only through `withTenant` / `withSystem`; every mutation `can()` + audit (system actions: a system audit row); webhooks verify → store → 200 → queue (already done in F3a); **no phone numbers, message bodies or tokens in logs, audit meta, alerts or error text**; the CRM never sends.

**Nothing here is verified against real Meta.** Everything is designed and tested against hand-built fixtures. §0 lists every Meta assumption and whether it comes from Meta's docs or is a guess.

---

## DECIDED 28 Nov 2026: every recommendation below was accepted by the user (Q1 to Q9). Build exactly as recommended.

Q9 status: F14b, F7 and F8a are already on `origin/master` (local `master` equals it as of 28 Nov); the sentence "12 commits ahead" in the header is out of date. The missing `0008_snapshot.json` check in T0 still applies.

## Questions that were open (recommendation first; none blocks T0 to T4)

| # | Question | Recommendation | Rejected alternative |
|---|---|---|---|
| Q1 | **Do history imports create leads?** (PRD: "unknown number creates contact + lead"; 6 months of history is mostly existing customers.) | **No.** History creates contacts, conversations, messages only. A history-only chat has no lead until that person writes again live (then: no open lead → new lead). Inbox shows "No lead yet" and disables MQL/SQL buttons for it (F3c). | One lead per historic chat: inflates "Leads (30 d)/90 d" and SQL rate with old customers, round-robins owners, can start F12 timers. A hybrid ("only chats active in the last 14 days") is arbitrary; skip. |
| Q2 | **Business writes first** (an `smb_message_echoes` message to a number we have never seen): lead? | **Contact + conversation, no lead.** The spec says a chat *from* an unknown number creates a lead. | Lead on any first contact: counts our own outreach as an inbound lead. |
| Q3 | **Bell `new_message` rows from F3b?** | **No.** `emitChange('message')` only (inbox refresh). "Unread" is F3c's definition (inbound since the viewer's last open); per-message bell rows would flood. `new_lead` (via `ingestLead`) and `connection_issue` (F3.8) still fire. | Notify per inbound message. |
| Q4 | **`leads.first_reply_at`** (nobody writes it today; F13a "median first reply", F12 "no reply in N min"). | John adds `markFirstReply(tx, leadId, at)` to `leads/index.ts` (sets only when NULL); F3b calls it for a live outbound (`origin app`) message with `ts` after the lead's `created_at`, never for history. | F3b writes `leads` directly (breaks module ownership) or F13a recomputes from `wa_messages` per lead (heavier; still possible, F3b leaves the columns for it, §11). |
| Q5 | **Early inactivity warning at ~12–13 days.** | **Skip.** The only documented signal is the `account_update` `PARTNER_REMOVED` with `disconnection_info.reason = PRIMARY_INACTIVITY` (about 14 days), which arrives *after* the link is gone. Nothing we store proves the Business app was opened (customer messages do not). | A "no echo for 12 days" heuristic: false alarms for clients who never message out. |
| Q6 | **Customer edits/deletes a message** (`messages` type `edit`/`revoke`, documented). | **Ignore in v1** (counted, not stored; the original text stays). Not in the spec. Flag: a revoked message stays visible in the CRM. | Apply edit/revoke (needs a message-update path and a policy on retention). Say if you want it as an Extra. |
| Q7 | **Add `declined` to `waSyncState`** (client chose not to share history in the app: documented error 2593109). | **Yes** (additive enum value; label "History not shared"). | Reuse `done` (hides that no history exists) or `missed` (wrongly says Reconnect needed). |
| Q8 | **Spec deviation:** the spec says "resumable chunks, cursor stored". Meta *pushes* history as webhooks after one request; there is no cursor to resume from. | Resume = our processing resumes (idempotent row handler + sweep) and the request step resumes (attempt markers). I edit the spec text in T13. `wa.history.sync` payload stays `{ numberId, cursor? }` with `cursor` unused. | Pretend a cursor exists. |
| Q9 | **Push order.** Local `master` holds F14b (hub, wizard, adapter registry), F7, F8a unpushed, plus many uncommitted edits in the working tree (not mine). F3b needs the hub registry and the 0008 migration. | Push (after `node scripts/verify.mjs`) F14b/F7/F8a **before** F3b starts, or rebase F3b on top. Also: **migration 0008 has no `0008_snapshot.json`** (§3.4), which must be fixed first. | Build F3b on a local-only base: the migration lane (single lane rule) breaks. |

---

## Decisions settled (each: choice, rejected alternative, why)

| # | Decision | Rejected | Why |
|---|---|---|---|
| D1 | `webhook.process` = **one job per `webhook_events` row**, dispatching on `payload.object`, then per `entry[].changes[].field`. Transactions are **per unit** (one message, one history thread), not per row. The row is finalised in its own last transaction. A **lease** column (`claimed_at`) makes the handler idempotent without a long transaction. | One transaction per row; one job per change. | A row can hold 1000 changes and a history change thousands of messages: one transaction would hold the client's project row lock (taken by `ingestLeadTx`) for the whole chunk and roll back everything on one bad item. Per-unit commits are safe because every unit is idempotent (`wa_messages.wa_message_id` unique) and the row is marked processed only after all units succeeded; a retry re-runs the row and the finished units are no-ops. One job per change would need a new payload and a second dedupe key. |
| D2 | **Sweep** = a new cron queue `meta.sweep` (`*/5 * * * *`, CONTRACTS §5 addition), which also runs the history-sync watchdog (§6.4). | Daily `maintenance` (too slow); piggy-back on `integration.health` (F14a, not built, `retryLimit 0`, wrong concern). | A lost job must be recovered in minutes. |
| D3 | **Routing** = a system-only read policy `wa_numbers_route` in migration 0009. | `SECURITY DEFINER` function. | `wa_numbers` has `FORCE ROW LEVEL SECURITY` and no role has BYPASSRLS (CLAUDE.md), so a definer function owned by the migrator is itself filtered by the policies (they are `TO app_user`/`TO app_system`, not the owner): it would return nothing unless we add a policy for the owner anyway, and a definer function is a bigger privilege than one read policy. The policy follows the existing `projects_list` and `lead_forms_key_read` pattern. |
| D4 | **Per-number health columns** on `wa_numbers` (`health`, `health_reason`, `health_at`). `integrations.status` for `whatsapp` = the worst of its numbers. | Only `integrations.status` / `note`. | One row per client per platform cannot say which number is in trouble, and the spec says one number must not drag the others down. |
| D5 | `recordMessage` takes its **mode from `origin`**: `customer` = live inbound, `app` = echo (outbound), `history` = backfill (no lead, no bell). | A separate `backfill` flag. | The contract already carries `origin`; no new field. |
| D6 | After a **PARTNER_REMOVED** (link lost) messages that still arrive for that number are **recorded** like any other. Only an **unknown** number or WABA creates nothing. | Drop messages for a disconnected number. | The webhook is signed, the number is the client's, and Meta stops sending after a disconnect anyway; a late or out-of-order message is real data. |
| D7 | Media: typed placeholder; a **caption is stored** in `text` (it is text the customer typed). | Drop the caption. | PRD: "media shown as typed placeholder"; the UI renders the type, the caption is useful context. |
| D8 | `wa_message_id` stays **globally unique** (frozen contract). A cross-project collision is skipped and alerted. | Make the key `(number_id, wa_message_id)`. | A wamid identifies one 1:1 message and one business number (groups excluded), so two clients cannot both hold it; a contract change for an impossible case is not worth it (§5.6). |

---

## 0. Meta assumption ledger (docs vs guess)

Sources: the **Coexistence onboarding page** and the **`account_update` reference** (read 2026-11-28 by a delegated reader that could not quote JSON verbatim and reported field lists, so shapes below are *field-level*; the implementer opens the pages before T4). The `smb_app_data` API reference page returned **HTTP 404**. The `messages` webhook for a normal customer text, `statuses[]` and the non-text types are **not** on the Coexistence page.

| ID | Assumption | Basis |
|---|---|---|
| A1 | Envelope `object` / `entry[].id` (WABA) / `changes[].field` / `changes[].value.metadata.phone_number_id` | Docs (F3a plan §12 sources) |
| A2 | `messages[]` text shape `{from, id, timestamp, type, text.body}`, `contacts[].wa_id` + `profile.name`, `timestamp` = epoch seconds as a string | Docs in general; **not re-read today**; matches the F3a fixtures (hand-built) |
| A3 | `smb_message_echoes` → `value.message_echoes[]` with `from` (business number), `to`, `id`, `timestamp`, `type`, content under the type name; `to` may be absent | Coexistence page |
| A4 | `history` → `value.history[]` with `metadata {phase 0\|1\|2, chunk_order, progress 0..100}` and `threads[] {id (customer phone, may be absent), messages[]}`; message has `from`, `id`, `timestamp`, `type`, `history_context.status`; `to` only on echoes; groups not included; a single webhook can hold thousands of messages; chunks may arrive out of order (use `chunk_order`); `progress 100` = complete; no webhook for an empty phase | Coexistence page |
| A5 | History media = `type: "media_placeholder"` with no content, then a **separate** history webhook carries the media object (`caption, mime_type, sha256, id`) for media from the last 2 weeks | Coexistence page. **Guess:** that the second webhook's message `id` equals the placeholder's wamid (so we can upgrade the type); if not, the placeholder stays `other` |
| A6 | Customer declined history: `history[0].errors[0].code = 2593109` (title "History sync is turned off by the business from the WhatsApp Business App") | Coexistence page. No other sync-failure payload is documented |
| A7 | `smb_app_state_sync` → `value.state_sync[]` items `{type: "contact", contact {full_name, first_name, phone_number?}, action: add\|remove, metadata.timestamp}` | Coexistence page, field list only |
| A8 | `POST /<phone_number_id>/smb_app_data` body `{messaging_product: "whatsapp", sync_type: "smb_app_state_sync" \| "history"}` → `{messaging_product, request_id}` (acceptance only); each step **once**; within **24 h** of onboarding | Coexistence page. Error responses and the repeat-request error code: **unknown (guess)** |
| A9 | `account_update` events: `PARTNER_ADDED`, `PARTNER_REMOVED` (`waba_info {waba_id, owner_business_id}`, optional `disconnection_info {reason, initiated_by}` only when the business used both the app and Cloud API), `ACCOUNT_OFFBOARDED`, `ACCOUNT_RECONNECTED` (no `waba_info`; `entry.id` = WABA), `ACCOUNT_DELETED`, `ACCOUNT_RESTRICTION`, `ACCOUNT_VIOLATION`, `DISABLED_UPDATE`. `reason` ∈ `ACCOUNT_DISCONNECTED, BUSINESS_DOWNGRADE, CHANGE_NUMBER, COMPANION_INACTIVITY (~30 d), PRIMARY_INACTIVITY (~14 d), USER_RE_REGISTERED`. `PRIMARY_INACTIVITY` is **not** an event name | `account_update` reference. Payloads of the restriction/violation/disabled events: **names only, shapes unknown** |
| A10 | There is **no webhook** for "permission removed" / "token revoked"; we find out when a Graph call fails | **Guess** (nothing in the docs read) |
| A11 | Graph error codes for the probe: 190 = token invalid/expired; 10 and 200–299 = permission missing; 100 + subcode 33 = object not found or no access | **Guess** from general Graph error conventions, not WhatsApp-specific |
| A12 | History window "180 days" (webhook section) vs "6 months" (feature table) | Docs, inconsistent; we store whatever arrives |
| A13 | History direction rule: `from` equals the thread's customer id → inbound, else outbound | **Guess** (docs say `to` is only on echoes) |
| A14 | New identity model: threads and contacts can carry `user_id` (BSUID) / `username` and **omit the phone** | Coexistence page. Such items are skipped (`no_phone`) in v1 (§13 R3) |
| A15 | Ordering between history, echoes and live messages for one message is **unspecified**; `history_context` and `chunk_order` give nothing across webhooks | Coexistence page says nothing → idempotent any-order merge (§5.4) |

**T4 re-check, 28 Nov 2026 (Coexistence and `account_update` pages re-read by delegated readers, still field-level, not verbatim; nothing here is verified against real Meta).** Differences from the ledger above, all built in:

| ID | Finding | Effect |
|---|---|---|
| A5 | The media follow-up is **not** wrapped in `history[]`/`threads[]`: it is `field: history` with `value.messages[]` directly (items `from, id, timestamp, type: image, image {caption, mime_type, sha256, id}`). Only for messages from the last two weeks. Whether its `id` equals the placeholder wamid is **still unknown** | `parseHistoryChange` returns `{ entries, loose }`: `loose` = direct `messages[]`, merged by wamid. Fixture `history-media-followup` rebuilt in that shape |
| A13 | History direction: `from` is the business number or the customer; `from_user_id` appears only on customer-sent messages; `to` only on echoes | Rule stays "`from` digits equal the thread id → inbound"; `from_user_id` present also counts as inbound (not used to override) |
| A7 | `smb_app_state_sync` contact also carries `user_id`, `parent_user_id`, `username`; `full_name`/`first_name` are omitted on `remove`. No JSON example on the page | Parser tolerant of all of these |
| A9 | `disconnection_info.initiated_by` ∈ `SYSTEM`, `USER` (fixtures said `BUSINESS`: fixed). `disconnection_info` sits in `value` next to `waba_info`. In Meta's partner examples **`entry.id` is not the WABA** (`waba_info.waba_id` differs): the account to route by is `waba_info.waba_id` when present, else `entry.id` | `parseAccountUpdate` returns both candidates; routing tries `waba_info.waba_id` first, then `entry.id`. Fixture `account-update-partner-removed-entry-differs` |
| A9 | `ACCOUNT_RESTRICTION` carries `restriction_info[]`, `ACCOUNT_VIOLATION` `violation_info`, `DISABLED_UPDATE` `ban_info {waba_ban_state: DISABLE\|REINSTATE\|SCHEDULE_FOR_DISABLE, waba_ban_date}`; `ACCOUNT_OFFBOARDED` / `ACCOUNT_RECONNECTED` / `ACCOUNT_DELETED` have no `waba_info`. Extra events exist (`AD_ACCOUNT_LINKED`, `PARTNER_APP_INSTALLED`, `CALLING_*`, …): all ignored | **Refinement of §7.8:** `DISABLED_UPDATE` with `waba_ban_state = REINSTATE` is a **recovery** (clears `restricted`), not an alert; `DISABLE` / `SCHEDULE_FOR_DISABLE` / missing state stay `restricted` as planned. Needs your OK only if you object; it is a one-line mapping |
| A8 | Confirmed: one request per `sync_type`, success body `{messaging_product, request_id}`, "you can only perform this step once", 24 h. **No error code for a repeat is documented** | R7 unchanged |
| A6 | The declined error also has `error_data.details`; it is the only history error code on the page | unchanged |
| edit/revoke | Confirmed: `field messages`, `type: edit` (`edit.original_message_id`, `edit.message`) and `type: revoke` (`revoke.original_message_id`) | Q6 unchanged (ignored in v1) |
| history phases | `phase` 0 = day 0–1, 1 = day 1–90, 2 = day 90–180; `progress 100` = complete; chunks may arrive out of order | unchanged |

Every parser is Zod `safeParse` per item with `.passthrough()`; an item that does not parse is **skipped and counted**, never thrown, never logged with content.

---

## 1. Current state vs target

| Item | Exists? | Action |
|---|---|---|
| `worker/registry.ts` `'webhook.process': {}`, `'wa.history.sync': {} // F3e` | empty slots | Fill both (the `F3e` comment is stale: it is F3b); add `'meta.sweep'` |
| `lib/queue/policy.ts` | `webhook.process` has no `expireInSeconds` (pg-boss default 15 min) | + `expireInSeconds: 1800` on `webhook.process`; + `'meta.sweep': { retryLimit: 0, cron: '*/5 * * * *' }` |
| `routes/webhooks/meta.ts` | stores, queues with `singletonKey = row id`, 200 | Unchanged |
| `webhook_events` | `id, provider, external_id, project_id, payload, received_at, processed_at, error` | + `claimed_at`, `swept_at`, `sweep_count`, partial index on unprocessed rows (§3.1) |
| `wa_numbers` | `phone_number_id` unique, `waba_id`, `onboarded_at`, `sync_state`, `sync_pct` | + health columns, sync bookkeeping columns, `declined` enum value, system routing policy (§3.1) |
| `wa_conversations` | unique `(number_id, contact_id)`, `last_message_at` | + `last_inbound_at`, `last_outbound_at` (inbox unread, no-reply alert) |
| `wa_messages` | `wa_message_id` unique, `direction`, `origin`, `type`, `text`, `ts` | No schema change |
| `whatsapp/service.ts` `connectWhatsApp` | resets `sync_state none`, `onboarded_at now` | Also reset health + sync bookkeeping, and enqueue `wa.history.sync` **after commit** (§7.1) |
| `whatsapp/graph.ts` | `exchangeCode`, `debugToken`, `listPhoneNumbers`, `subscribeApp` | + `requestSmbSync`, `getPhoneNumber` (probe) |
| `leads/ingest.ts` `ingestLeadTx` / `ingestLead` | exists, exported (`afterCommit` for the bell) | Used as is. Not changed |
| `contacts` `findOrCreateContact`, `leads` `normalisePhone` | exported | Used as is |
| `notifications` `notify` / `notifyTx` | rows + change feed; **`email` flag is a no-op** ("arrives with F14") | Used for the bell. The alert **email** is sent by F3b through `email.send` (§6.6) |
| `lib/email` templates | `invite, code, reset, alert` | + `connection_issue` (EN; AR/FR at the D18 batch) |
| `integrations/hub/registry.ts` (F14b, **local only**) | `Adapter` has no `health` / `refresh` | + optional `health`, `refresh` (CONTRACTS §4 Adapter); whatsapp wires them |
| `tests/fixtures/whatsapp/**` | 6 webhook + 8 graph fixtures, **all hand-built**; phones `+1 555 010 xxxx` | Add fixtures (§9.1). **The 555 numbers are not valid per `libphonenumber-js` (checked: `+15550100002` → invalid)**, so `ingestLead` would store such a contact without a phone and never match it: new fixtures use valid fake UAE numbers |
| web `wa-number-list.tsx` + `integrations.json` | shows `sync.<state>` | + `sync.declined`, health/reconnect cell (§4.3) |
| `0008_snapshot.json` | **missing** (journal lists 0008; `meta/` stops at 0007) | Fix first (§3.4) |

Spec deviations (noted in T13): "resumable chunks / cursor stored" (Q8); "history within 24 h" means the **request** within 24 h (A8), watchdog also marks a stalled sync `missed` (§6.4).

---

## 2. Contract changes (one `contracts:` commit, T1; Alex is the only dev touching these files, John told first)

All additive except one loosening (marked). After it: `node scripts/sync-contracts.mjs`, both apps typecheck.

### 2.1 `common.ts`
```ts
export const waSyncState = z.enum(['none', 'syncing', 'done', 'missed', 'declined']); // + 'declined' (Q7)
```
`db/schema/enums.ts` already derives `waSyncStateEnum` from it (migration adds the value).

### 2.2 `functions.ts`
```ts
export const recordMessageResult = z.object({
  messageId: z.uuid(),
  duplicate: z.boolean(),
  leadId: z.uuid().nullable(),   // LOOSENED: null for history and for business-first chats (Q1, Q2); no consumer exists yet (grep)
});
```
`recordMessageInput` unchanged (`origin` carries the mode, D5).

### 2.3 `jobs.ts`
```ts
export const emailTemplate = z.enum(['invite', 'code', 'reset', 'alert', 'connection_issue']);
// jobs: 'meta.sweep': z.object({})            // CONTRACTS §5 row: cron 5 min, producer worker (A), consumer A
// 'wa.history.sync' stays z.object({ numberId: z.uuid(), cursor: z.string().optional() }); cursor is reserved, unused (Q8)
```

### 2.4 `whatsapp.ts`
```ts
export const waHealthReason = z.enum([
  'disconnected', 're_registered', 'number_changed', 'downgraded', 'inactivity', 'companion_inactivity',
  'offboarded', 'restricted', 'deleted', 'token_rejected', 'token_expired', 'token_expiring', 'permission_removed',
]);
export const waNumber = z.object({            // F3a fields + three client-safe additions
  id: z.uuid(), phoneE164: e164, label: z.string().nullable(),
  syncState: waSyncState, syncPct: z.number().int().min(0).max(100), onboardedAt: iso,
  health: healthState,                         // connected | needs_attention | broken | not_connected
  healthReason: waHealthReason.nullable(),
  needsReconnect: z.boolean(),                 // health is not connected, or syncState is missed
});
// Chat read shapes for F3c (functions only in F3b, no routes). Strict: no owner, stage, notes, wamid.
export const waChatSummary = z.object({
  conversationId: z.uuid(), numberId: z.uuid(), numberLabel: z.string().nullable(),
  contactId: z.uuid(), contactName: z.string().nullable(), contactPhone: e164,
  lastMessageAt: iso.nullable(), lastInboundAt: iso.nullable(), lastOutboundAt: iso.nullable(),
  lastPreview: z.string().nullable(),          // text of the last message, or null for media
  lastType: msgType,
  lead: z.object({ id: z.uuid(), status: leadStatus }).nullable(),   // the contact's open lead, else null (Q1)
  numberHealth: healthState,
}).strict();
export const waChatMessage = z.object({
  id: z.uuid(), direction, origin, type: msgType, text: z.string().nullable(), ts: iso,
}).strict();
export const waChatsPage = z.object({ chats: z.array(waChatSummary), nextCursor: z.string().nullable() });
export const waThreadPage = z.object({ messages: z.array(waChatMessage), nextCursor: z.string().nullable() }); // newest first, page upward
```
Web tests that build a `WaNumber` (`whatsapp-card.test.tsx` `number()` factory) get the three new fields (Alex's own F14b files).

### 2.5 `audit.ts` (`knownAuditActions` +2, actor `system`, no phone numbers or Meta ids)
- `wa_number.sync_changed`: `entity 'wa_number'`, `entityId` = number id, `meta { from, to, pct }`.
- `wa_number.health_changed`: `entity 'wa_number'`, `entityId` = number id, `meta { from, to, reason }`.

Existing `lead.created` / `lead.merged` rows are written by `ingestLeadTx` (not duplicated). Per-message recording writes **no** audit row (volume; the raw event row and the message row are the record).

### 2.6 Docs in T13
CONTRACTS.md: change line, §3 `wa_numbers`/`wa_conversations`/`webhook_events` columns, §4 `recordMessage` (nullable, origin = mode) and Adapter `health`/`refresh` semantics, §5 `meta.sweep` row and the `webhook.process` / `wa.history.sync` notes.

---

## 3. Data model and migrations

### 3.1 Migration `0009_f3b_wa_sync_health.sql` (generated by `pnpm db:generate`, then the policy hand-appended; filename tag may differ, **number = next free after `git pull --rebase`**)

**Number and clock.** Next free number is **0009** (0000–0008 exist). The journal's latest `when` is **1795805727868** (0008). The new entry's `when` must be **strictly greater** than every earlier entry (Drizzle compares a file's `when` with the latest stored `created_at` and silently skips a migration older than that; a review already found this bug in 0007). `drizzle-kit generate` uses `Date.now()`, which is larger on any correct clock; the test in §9.5 enforces it either way. If another migration lands before the push, renumber and re-check; never edit a pushed migration.

| Table | Change | Why |
|---|---|---|
| enum `wa_sync_state` | `ADD VALUE 'declined'` | Q7 |
| `wa_numbers` | `health health_state NOT NULL DEFAULT 'connected'`, `health_reason text`, `health_at timestamptz` | D4 per-number health |
| `wa_numbers` | `sync_contacts_at timestamptz`, `sync_history_at timestamptz` (request **accepted**), `sync_attempt_at timestamptz` (last request **started**), `sync_last_chunk_at timestamptz` | request markers and the stall clock (§6.4) |
| `wa_conversations` | `last_inbound_at timestamptz`, `last_outbound_at timestamptz` | unread / no-reply queries (§11) |
| `wa_conversations` | `CREATE INDEX wa_conversations_unreplied_idx ON wa_conversations (project_id, last_inbound_at) WHERE last_outbound_at IS NULL OR last_inbound_at > last_outbound_at` | no-reply alert (F12), Unread tab (F3c) |
| `webhook_events` | `claimed_at timestamptz`, `swept_at timestamptz`, `sweep_count integer NOT NULL DEFAULT 0` | lease + sweep (§6.2) |
| `webhook_events` | `CREATE INDEX webhook_events_unprocessed_idx ON webhook_events (received_at) WHERE processed_at IS NULL` | sweep and the watchdog read only the unprocessed tail |
| RLS | policy below | D3 |

```sql
-- Routing a webhook to its client is a cross-project read, before any project is known (withSystem(null)).
-- Same pattern as projects_list and lead_forms_key_read. SELECT only, system role only: app_user is not on it,
-- and every write after routing runs under withSystem(<projectId>), where the tenant policies apply.
CREATE POLICY wa_numbers_route ON wa_numbers FOR SELECT TO app_system
  USING (app_project_id() IS NULL);
```
Consequence stated plainly: any `withSystem(null)` code can read every `wa_numbers` row (phone, ids, no tokens). Only `whatsapp/route-number.ts` may do that (a static test enforces it, §9.4).

**`client_access` / RLS.** No new table, so no new `app_secure_tenant_table` call and the 20-table registry (`CLIENT_ACCESS`) is unchanged. Existing: `wa_numbers write`, `wa_conversations read`, `wa_messages read`. The new health/sync columns are writable by a client's session in theory (`write` on `wa_numbers`) but no route exposes any write; only the worker and connect service write them, as `app_system`. Test (§9.4) proves a client cannot read another client's number and that `app_user` cannot use the new policy.

**Backfill safety (seeded and existing rows).** Local and staging hold seed `wa_numbers`, `wa_conversations`, `wa_messages` (`api/src/db/seed.ts`). All new columns are nullable or have defaults: existing numbers become `health 'connected'`, `sync_state` unchanged, bookkeeping NULL. **No job is started for existing rows**: only `connectWhatsApp` enqueues a sync, and the watchdog only acts on numbers that have a token row and `onboarded_at` within 24 h (seed numbers have no token). `last_inbound_at` / `last_outbound_at` are backfilled in the migration:
```sql
UPDATE wa_conversations c SET
  last_inbound_at  = (SELECT max(ts) FROM wa_messages m WHERE m.conversation_id = c.id AND m.direction = 'in'),
  last_outbound_at = (SELECT max(ts) FROM wa_messages m WHERE m.conversation_id = c.id AND m.direction = 'out');
```
Production has no WhatsApp rows yet (F3a not connected), so this is cheap there. The seed (John's `seed.ts` / `seed/*`, locally modified): tell John the seed should set `health` and the two conversation columns for new demo data; not required for the migration to pass (`wa-numbers` seed rows keep working).

### 3.2 Schema files
`modules/whatsapp/schema.ts` and `modules/webhooks/schema.ts` get the columns. The barrel `db/schema/index.ts` is **not touched** (no new table).

### 3.3 Ownership of the data
Alex owns `wa_*` and `webhook_events`; `contacts`, `leads`, `notifications`, `projects` are John's and are used only through their exports (`findOrCreateContact`, `ingestLeadTx`, `normalisePhone`, `notifyTx`) plus the same `SELECT … FOR UPDATE` on `projects` that `ingestLeadTx` itself runs (project row lock), which is a read the plan keeps inside `whatsapp/record-message.ts`.

### 3.4 Pre-flight: the missing 0008 snapshot (blocking, T0)
`api/src/db/migrations/meta/` has snapshots 0000–0007 but none for 0008, while the journal and the code (`pipeline_stages_project_position_unique`) include it. `drizzle-kit generate` diffs against the **latest snapshot (0007)**, so the next `db:generate` would re-emit 0008's `ADD CONSTRAINT` in 0009 and the migration would fail on a database that already ran 0008. T0: run `pnpm db:generate` on a clean tree **before** changing any schema; if it produces anything, that output is exactly the missing 0008 snapshot delta: add `0008_snapshot.json` (the generated next snapshot, with no SQL file) in its own `F8a:`/`db:` commit (owner of 0008 = John's F8a; tell him), then proceed. Add a test: every journal tag has a `meta/<idx>_snapshot.json` (§9.5).

---

## 4. Module layout

### 4.1 api (`api/src`)

| File | Job |
|---|---|
| `contracts/{common,functions,jobs,whatsapp,audit}.ts` | §2 |
| `modules/whatsapp/schema.ts`, `modules/webhooks/schema.ts` | §3 |
| `modules/whatsapp/payload.ts` | Pure, no DB. Zod shapes (passthrough) and normalisers: `parseEnvelope`, `parseMessagesChange`, `parseEchoesChange`, `parseHistoryChange`, `parseStateSync`, `parseAccountUpdate`; `mapType(type, content) → { type: msgType, text?: string, ignore?: 'reaction'\|'edit'\|'revoke' }`; `tsToIso(epochSeconds, fallback)` (rejects non-numeric, before 2009 or more than 2 days ahead → fallback); `customerPhone(waId)` → E.164 via `normalisePhone('+'+digits, city)` or `null` |
| `modules/whatsapp/route-number.ts` | **The only reader of `wa_numbers` under `withSystem(null)`**: `routeByPhoneNumberId(id)`, `routeByWaba(wabaId)` → `{ numberId, projectId, wabaId, phoneNumberId, health, healthReason, syncState, onboardedAt }[]` |
| `modules/whatsapp/record-message.ts` | `recordMessageTx(tx, input, extra?) → { result, afterCommit }` (everything in §5.5) and the contract function `recordMessage(input)` (own `withSystem(projectId)` + `afterCommit`, errors reported like `ingestLead`) |
| `modules/whatsapp/history.ts` | `processHistoryChange(ctx, change)`: threads → one unit each; progress; declined handling |
| `modules/whatsapp/process.ts` | `processWhatsappPayload(payload, hooks) → { projectIds, errors: string[], counts }`: the dispatch table of §5 |
| `modules/whatsapp/sync.ts` | `requestHistorySync(numberId, now?)` (decrypt, Graph calls, markers) and `watchSyncs(now?)` (watchdog used by the sweep) |
| `modules/whatsapp/health.ts` | `applyHealthEvent(…)` (transition + audit + feed + aggregate + alert), `aggregateIntegrationHealth(tx, projectId)`, `whatsappHealth(integrationId, now?)`, `whatsappRefresh(integrationId, deps?)` (§6.5) |
| `modules/whatsapp/alerts.ts` | `sendConnectionIssue(projectId, number, to-state, reason)` after commit: bell + emails (§6.6) |
| `modules/whatsapp/read.ts` | F3c read functions (§11) |
| `modules/whatsapp/graph.ts` | + `requestSmbSync(c, token, phoneNumberId, syncType) → { requestId \| null }`, + `getPhoneNumber(c, token, phoneNumberId) → { isOnBizApp, platformType }`; both reuse `call()` (timeout, `appsecret_proof`, Zod, `GraphError` with codes only) |
| `modules/whatsapp/service.ts` | connect: reset health and sync bookkeeping; enqueue `wa.history.sync` after commit (§7.1) |
| `modules/whatsapp/index.ts` | exports: `whatsappRoutes`, `listWaNumbers`, `waConfigOf`, `recordMessage`, `processWhatsappPayload`, `requestHistorySync`, `watchSyncs`, `whatsappHealth`, `whatsappRefresh`, read functions |
| `modules/webhooks/process.ts` | `processWebhookRow(id, handlers, now?)`: claim → dispatch by `object` → finalise (§6.2). `claim`, `heartbeat`, `release`, `finalise` |
| `modules/webhooks/dispatch.ts` | `const objectHandlers = new Map<string, ObjectHandler>()`; F3b registers `whatsapp_business_account`; F5 later registers `page` |
| `modules/webhooks/sweep.ts` | `sweepUnprocessed(now?, enqueue?)` (§6.3) |
| `modules/webhooks/index.ts` | + `processWebhookRow`, `sweepUnprocessed`, `registerObjectHandler` |
| `worker/jobs/webhook-process.ts`, `worker/jobs/wa-history-sync.ts`, `worker/jobs/meta-sweep.ts` | thin `JobHandler`s |
| `worker/registry.ts` | fill the three slots; `tag` functions return fixed strings (`'meta'`, `'sync'`, `'sweep'`: never an id with PII) |
| `lib/queue/policy.ts` | §1 |
| `lib/email/templates/connection-issue.ts` + `templates/index.ts` case | EN template, schema `{ projectName, state: 'needs_attention'\|'broken', reasonKey: waHealthReason, reconnectUrlPath: string }`, no phone, no message text |
| `modules/integrations/hub/registry.ts` | `Adapter` gets `health?(integrationId)` and `refresh?(integrationId)`; whatsapp entry points to `whatsappHealth` / `whatsappRefresh` |
| `.env.example` | no new variable (worker already has `META_APP_ID`, `META_APP_SECRET`, `TOKEN_ENC_KEY`) |

**Not touched:** `app.ts` (no new route), `routes/webhooks/meta.ts`, `db/schema/index.ts`, `lib/tenant`, `lib/crypto`, `leads/*`, `contacts/*`, `notifications/*`.

### 4.2 Logging rules inside these files
Logs carry only: job name, row id, field name, integers (`items`, `skipped`, `ignored`, `created`, `duplicates`), reason codes, Graph `code/subcode/fbtraceId`. Never a phone number, `wa_id`, contact name, message text, token or payload. The `webhook_events.error` text is a **code list** (e.g. `unknown_number,skipped_items:3`), at most 200 characters.

### 4.3 web (Alex's F14b files; no John file)
| File | Change |
|---|---|
| `src/contracts/*` | regenerated only |
| `src/components/integrations/wa-number-list.tsx` | add a status cell: health pill when not `connected`, and for `needsReconnect` a "Reconnect" button that opens the existing QR step (the wizard) |
| `messages/en/integrations.json` | `whatsapp.sync.declined` ("History not shared"), `whatsapp.health.{connected,needs_attention,broken,not_connected}`, `whatsapp.healthReason.<reason>` (plain words, no phone), `whatsapp.reconnect`, `whatsapp.reconnectHint` ("Disconnect the number in the WhatsApp Business app first (Settings → Account → Business Platform), then connect again."). AR/FR at the D18 batch. Logical properties only; RTL checked |
| `whatsapp-card.test.tsx`, `wizard.test.tsx` | factories + new states |
| brand | one primary red button per view stays "Connect a WhatsApp number"; the Reconnect action is secondary (black outline); icons SVG; read `skills/sharkx-brand-guidelines/SKILL.md` before T11 |

---

## 5. `webhook.process` dispatch

### 5.1 Row level (`modules/webhooks/process.ts`)
1. **Claim** (lease, not a long transaction), `withSystem(null)`:
```sql
UPDATE webhook_events SET claimed_at = now()
WHERE id = $1 AND processed_at IS NULL
  AND (claimed_at IS NULL OR claimed_at < now() - interval '15 minutes')
RETURNING id, provider, payload;
```
No row returned → already processed, or another worker holds a live lease → **return normally** (log `skipped: processed|claimed`). Row missing (pruned) → return.
2. Parse `payload` with `envelope = { object: z.string(), entry: z.array(z.unknown()) }`. Failure → finalise with `error = 'bad_envelope'` (never throw: no loop).
3. `objectHandlers.get(payload.object)`; none (`page`, `instagram`, anything unknown) → finalise with `error = 'object_not_handled:<object truncated to 40 chars, [a-z_] only>'`. F5 registers `page` later; until then those rows are closed with a reason, so the table cannot grow.
4. Run the handler (below). **Heartbeat** `UPDATE webhook_events SET claimed_at = now() WHERE id = $1` after every unit.
5. **Finalise** (own transaction):
```sql
UPDATE webhook_events
SET processed_at = now(), project_id = $2, error = $3, claimed_at = NULL
WHERE id = $1 AND processed_at IS NULL;
```
`project_id` is set only when every routed change belongs to one project, else NULL. `error` is NULL on a clean run.
6. **Any thrown error** (database, unexpected): `UPDATE … SET claimed_at = NULL` (so pg-boss's retry, 10 s later, can claim), rethrow. pg-boss retries 5× with backoff; on the last attempt `runJob` calls `reportError` (fingerprint `job:webhook.process:meta`, no payload). The row stays unprocessed; the sweep picks it up (§6.3).

A crash that skips step 6 leaves the lease; it expires after 15 minutes and the sweep re-queues.

### 5.2 Change level (`processWhatsappPayload`): field → handler → effect

Routing per change, **not per row** (one POST can carry several WABAs and numbers). Messages/echoes/history/state sync route by `value.metadata.phone_number_id`; `account_update` routes by `entry[].id` (WABA). Routed numbers are cached for the row.

| `field` | Parser | Handler | Effect | Unknown/odd |
|---|---|---|---|---|
| `messages` | `parseMessagesChange` | per item `recordMessageTx` (`origin 'customer'`, `direction 'in'`) | message + conversation + lead linking (§5.5) + `emitChange('message')` | item without phone → `skipped` (`no_phone`); `type` `reaction`/`edit`/`revoke` → `ignored` (Q6); `statuses[]` and `errors[]` → `ignored` (counted); unknown `type` → stored as `other` |
| `smb_message_echoes` | `parseEchoesChange` | per item `recordMessageTx` (`origin 'app'`, `direction 'out'`, customer = `to`) | as above; no lead from a business-first chat (Q2); calls Q4 `markFirstReply` once John exports it | `to` absent → `skipped` (`no_phone`) |
| `history` | `parseHistoryChange` | `processHistoryChange` (§7.3) | messages with `origin 'history'` (no lead, no bell), `sync_pct`, `sync_last_chunk_at`, `sync_state` | `errors[0].code = 2593109` → `declined`; any other error code → counted `history_error:<code>` and `reportError` fingerprint `wa.history:error:<code>` |
| `smb_app_state_sync` | `parseStateSync` | `applyStateSync` | for `action: add` only: **fill the name of an existing contact that has none** (match by E.164, never create, never overwrite); `remove` and everything else ignored | not an existing contact → `ignored` |
| `account_update` | `parseAccountUpdate` | `applyHealthEvent` (§6.5) | health transition on every number of that WABA, bell + email on worsening | unknown WABA → `unknown_waba`; unknown `event` → `ignored` (logged by name) |
| anything else (`message_template_status_update`, `phone_number_quality_update`, …) | none | none | none | `ignored` (counted per field name) |

Unrouted: unknown `phone_number_id` → that change closes with code `unknown_number`; unknown WABA → `unknown_waba`; a WABA whose numbers span more than one project → `ambiguous_waba` + `reportError` (nothing is written). **Nothing is created for an unknown number**: no contact, lead, conversation or message.

### 5.3 Partial failure and retry safety
- Units commit independently; the row finishes only after every unit finished or was skipped on a parse error.
- Retry re-runs the whole row from the top; finished units hit `wa_message_id` unique and count as `duplicate`; `emitChange` and notifications are produced only by the run that inserted the row.
- A unit that throws (database) aborts the row run → release lease → retry.
- Per-item parse failure is not an error: counted into `skipped_items:<n>`; written to `webhook_events.error`.

### 5.4 Error text catalogue (`webhook_events.error`, comma-joined, ≤200 chars)
`bad_envelope`, `object_not_handled:<object>`, `unknown_number`, `unknown_waba`, `ambiguous_waba`, `skipped_items:<n>`, `history_declined`, `history_error:<code>`, `collision:<n>` (cross-project wamid, §5.6).

---

## 5.5 `recordMessage()` (CONTRACTS §4) in detail

`recordMessageTx(tx, input, extra: { contactName?: string })` runs inside the caller's `withSystem(projectId)` transaction.

1. **Project lock** `SELECT id FROM projects WHERE id = $1 FOR UPDATE` (the lock `ingestLeadTx` takes anyway). One client's recording is serial: no duplicate contact, no double lead, no race on the `wa_message_id` insert.
2. **Number**: `SELECT … FROM wa_numbers WHERE id = $numberId AND project_id = $projectId` (RLS-visible) else `NOT_FOUND`.
3. **Phone**: `input.customerPhone` is E.164 by contract; re-validate with `normalisePhone` (valid only), else `VALIDATION` (the processor skips such items before this).
4. **Duplicate fast path**: `SELECT … FROM wa_messages WHERE wa_message_id = $1` (project-scoped by RLS). Found → apply the **merge rules** (below), return `{ messageId, duplicate: true, leadId: <current open lead or null> }` with **no** lead creation, no bell, no `emitChange`.
5. **Contact and lead by origin** (all inside this transaction, "same transaction as the message", PRD F3.5):
   - `customer` (live inbound): `findOrCreateContact(tx, projectId, { e164, name })`. Look up the contact's **open lead** (exactly the rule `ingestLeadTx` uses: `leads.contact_id = contact`, `status <> 'not_qualified'`, `is_test = false`, newest first). Found → **attach** (no ingest call: avoids one `merged` event and `lead.merged` audit per message). None found (unknown number, or only closed leads such as Not qualified) → `ingestLeadTx(tx, { projectId, source: 'whatsapp', externalId: waMessageId, phone: e164, name, answers: {}, receivedAt: ts })`: creates the lead (round-robin owner, first stage, `lead_events`, `lead.created` audit, `emitChange('lead')`) and returns `afterCommit` for the `new_lead` bell. `externalId = waMessageId` makes the lead creation itself idempotent on `(project, source, externalId)`.
   - `app` (echo, outbound): `findOrCreateContact` (name from nothing); open lead if any, else **no lead** (Q2).
   - `history`: `findOrCreateContact`; **no lead, no ingest, no bell** (Q1); `leadId` null.
6. **Conversation** per `(number, contact)`:
```sql
INSERT INTO wa_conversations (project_id, number_id, contact_id, last_message_at, last_inbound_at, last_outbound_at)
VALUES (…) ON CONFLICT (number_id, contact_id) DO UPDATE SET
  last_message_at  = GREATEST(wa_conversations.last_message_at,  EXCLUDED.last_message_at),
  last_inbound_at  = GREATEST(wa_conversations.last_inbound_at,  EXCLUDED.last_inbound_at),
  last_outbound_at = GREATEST(wa_conversations.last_outbound_at, EXCLUDED.last_outbound_at)
RETURNING id, (xmax = 0) AS inserted;
```
   `GREATEST` ignores NULL, and uses message `ts`, not arrival time, so out-of-order delivery never moves `last_message_at` backwards. **Two numbers of one client messaging the same customer**: one `contacts` row (unique `(project_id, phone_e164)`), two `wa_conversations` rows (different `number_id`).
7. **Insert** `INSERT INTO wa_messages … ON CONFLICT (wa_message_id) DO NOTHING RETURNING id`. Under the project lock the only way this returns nothing is a **cross-project collision** (the visible-row lookup in step 4 found nothing): count `collision`, `reportError` fingerprint `wa.message:collision` (no ids), return `duplicate: true`; the item is skipped (D8).
8. `emitChange(tx, 'message', projectId, conversationId)` for `customer`/`app`; for `history` only when the conversation was **inserted** by this unit (one feed row per new chat, not per message).
9. Return `{ messageId, duplicate: false, leadId }`.

**Direction / type / ts / text mapping** (`payload.ts`)
- `direction`: inbound `messages` → `in`; echoes → `out`; history → `in` when `message.from` digits equal the thread id digits, else `out` (A13). With no thread id (A14) the thread is skipped.
- `type` map: `text` → `text`; `image|audio|video|document|sticker|location` → same; `button` → `text` (button text); `interactive` → `text` (reply title); `media_placeholder`, `order`, `contacts`, `system`, `unsupported`, unknown → `other`. `text` = `text.body` or the media `caption`; none otherwise. Capped at 8000 chars. NUL already stripped when the row was stored.
- `ts` = `tsToIso(timestamp, fallback = row received_at)`.

**Merge rules when the same `wa_message_id` arrives again (history / echo / live in any order, A15)**
| Field | Rule |
|---|---|
| `direction`, `ts`, `conversation_id` | **first writer wins**, never changed |
| `origin` | `customer`/`app` **beat** `history` (live evidence). `history` never overwrites a live origin. Between `customer` and `app` the first stays (they cannot both be true of one wamid) |
| `type` | an existing `other` is upgraded to a real type (history media placeholder, then media object); otherwise unchanged |
| `text` | `COALESCE(existing, incoming)`: filled only if empty |
The update is a `SELECT … FOR UPDATE` + `UPDATE` inside the project lock (not `ON CONFLICT DO UPDATE`, which would need RLS visibility of a foreign row).

**Idempotent replay guarantee**: the end state after replaying `history + live + echoes` in any order, any number of times, equals the end state of one in-order pass (tested, §9.3).

### 5.6 The `wa_message_id` collision
A WhatsApp message id identifies one message of one 1:1 chat on one business number; two clients' numbers cannot both be in the same chat (groups are excluded). If it ever happens (a Meta change, a number moved between clients), the foreign row is invisible (RLS), the insert is skipped, and an alert fires with a count only. Rejected: composite uniqueness (a frozen-contract change for an impossible case).

---

## 6. Jobs and queues

| Queue | Payload | Producer | Consumer | Policy |
|---|---|---|---|---|
| `webhook.process` | `{ webhookEventId }` | route (F3a), sweep | `worker/jobs/webhook-process.ts` → `processWebhookRow` | `retryLimit 5, retryDelay 10, backoff`, **`expireInSeconds 1800`** (was default 15 min; a large history row must not expire mid-run) |
| `wa.history.sync` | `{ numberId }` (`cursor` reserved) | `connectWhatsApp` after commit; sweep watchdog | `worker/jobs/wa-history-sync.ts` → `requestHistorySync` | unchanged: `retryLimit 3, retryDelay 60, backoff, expire 3600` |
| `meta.sweep` (new) | `{}` | cron `*/5 * * * *` (worker) | `worker/jobs/meta-sweep.ts` → `sweepUnprocessed` + `watchSyncs` | `retryLimit 0` |

`enqueue()` always runs after the producing transaction commits (existing rule). No payload carries a secret or PII.

### 6.1 Why pg-boss alone is not enough (restating the F3a review)
`singletonKey` dedupes only inside a fixed clock-hour bucket: a retry across the hour boundary can queue a second job (harmless: the lease and idempotent units), and a retry inside the hour after the first job already failed or finished gets `null` from `send()` (the route ignores it). So correctness rests on three layers: **lease + per-unit idempotency** (handler), **`processed_at`** (finish marker), **sweep** (recovery).

### 6.2 Lease: see §5.1. Lease 15 min, heartbeat per unit, job expiry 30 min.

### 6.3 Sweep (`sweepUnprocessed`), exact query
Inside `withSystem(null)`:
```sql
SELECT id, sweep_count FROM webhook_events
WHERE provider = 'meta'
  AND processed_at IS NULL
  AND received_at < now() - interval '10 minutes'
  AND (claimed_at IS NULL OR claimed_at < now() - interval '15 minutes')
  AND (swept_at IS NULL OR swept_at < now() - interval '30 minutes')
  AND sweep_count < 10
ORDER BY received_at
LIMIT 100
FOR UPDATE SKIP LOCKED;
-- then, same transaction:
UPDATE webhook_events SET swept_at = now(), sweep_count = sweep_count + 1 WHERE id = ANY($ids);
```
After commit, per id: `enqueue('webhook.process', { webhookEventId: id }, { singletonKey: id + ':s' + (sweep_count + 1) })` (a new key per sweep generation, so the hour bucket never swallows it). A failed enqueue is retried by the next generation 30 minutes later.
- **Stuck rows** (`sweep_count >= 10`, ≈ 5 hours of failures): the same run counts them and calls `reportError` once per run with fingerprint `meta.sweep:stuck` and the count only (renamed `webhook.sweep:stuck` in F9b, with the count per provider, because the sweep now serves Google and TikTok too). They stay unprocessed and are never pruned (F3a rule), so nothing is lost; an operator reads `error_log` and the row.
- The `10 minutes` guard means a healthy row (job queued seconds ago) is never touched.

### 6.4 History-sync watchdog (`watchSyncs`, same cron)
All reads through `route-number.ts`-style `withSystem(null)` (the new policy) and writes under `withSystem(projectId)`. Per number with `sync_state IN ('none','syncing')`:
| Condition | Action |
|---|---|
| `none`, `sync_history_at IS NULL`, token row exists, `now < onboarded_at + 24h`, no sync attempt in the last 10 min | enqueue `wa.history.sync { numberId }` (`singletonKey numberId:<epoch 10-min bucket>`) |
| `sync_history_at IS NULL` and `now >= onboarded_at + 24h` | `sync_state = 'missed'`, audit `wa_number.sync_changed`, `emitChange('health')` (UI says Reconnect needed; no email, live messages still work) |
| `syncing`, `sync_pct < 100`, and `now - coalesce(sync_last_chunk_at, sync_history_at) > 12h` | `missed` (stalled; same effect) |
| `syncing`, `sync_pct = 100`, `sync_last_chunk_at < now - 10 min`, and **no** unprocessed row with `payload @> '{"entry":[{"changes":[{"field":"history"}]}]}'` received since `onboarded_at` | `done`, audit, `emitChange('health')` |
A chunk that arrives after `missed` is **still processed** (data is data); the history handler then sets `syncing` or, at progress 100, the watchdog finishes it `done` (the state follows the evidence).

### 6.5 Health refresh and F14a
Not a job of F3b: F14a's `integration.health` cron calls the adapter functions (§7.6).

### 6.6 Alert email (via `email.send`, existing queue)
After the health-transition commit, `alerts.ts`:
1. `notifyTx`-based bell, `kind: 'connection_issue'`, `refId` = the integration id, for roles `manager`, `super_admin`, `client` (the client's active users). Uses `notify()` as exported.
2. Emails (`enqueue('email.send', …)`), template `connection_issue`, data `{ projectName, state, reasonKey, reconnectUrlPath: '/p/<projectId>/integrations' }`: one to `ALERT_EMAIL` (locale `en`) and one per active **client user of this project** (their `locale`). Managers and the super admin get the bell only (spec: alert inbox + that client's users). The `to` address is the existing `email.send` payload field; the **body carries no phone number, name or message text**.
3. `singletonKey = conn:<numberId>:<health_at ms>:<recipient index>`; flapping guard `hit(tx, rateKey('wa-health', numberId), { limit: 3, windowSec: 3600 })`: beyond it the bell/email are skipped and the row is still recorded.
4. **Only on worsening** (`connected → needs_attention|broken`, `needs_attention → broken`), one alert per state change; no email on recovery.

---

## 7. Flows end to end

### 7.1 Connect hook (F3a code, F3b additions)
`connectWhatsApp` transaction (existing) additionally sets `health 'connected'`, `health_reason NULL`, `health_at now()`, `sync_contacts_at/sync_history_at/sync_attempt_at/sync_last_chunk_at NULL` (a reconnect restarts everything, like `onboarded_at`). After commit: `enqueue('wa.history.sync', { numberId }, { singletonKey: numberId + ':' + onboardedAtMs })`. An enqueue failure does not fail the connect (logged; the watchdog starts the sync within 5 minutes).

**What the client "approves":** the history approval is a prompt **inside the WhatsApp Business app** during the QR step (Meta: the business chooses whether to share history). The CRM has nothing to approve; if the client says no, Meta sends the `history` error 2593109 (A6) and the number becomes `declined`. The F14b wizard step copy (existing `qr` step) is extended to say "choose to share your chat history when the app asks".

### 7.2 Live customer message
```
Meta POST → F3a route: signature ✓ → INSERT webhook_events → enqueue webhook.process → 200
worker: processWebhookRow: claim lease → envelope ✓ → object handler (whatsapp_business_account)
  per change (field messages): route phone_number_id → {numberId, projectId}      [withSystem(null), wa_numbers_route]
  per item: withSystem(projectId) tx { recordMessageTx: lock → number → dup? → contact → open lead? → ingestLeadTx if none → conversation → message → emitChange } 
            → afterCommit() (new_lead bell, errors reported not thrown)
  heartbeat; finalise (processed_at, project_id, error)
inbox: /api/events change kind message → refetch
```

### 7.3 History chunk
`history` change → route number → for each `history[]` entry: if `errors` → declined/error handling; else `metadata.progress` and for each thread → **one transaction per thread**: for each message `recordMessageTx` (`origin 'history'`), then (same transaction) `UPDATE wa_numbers SET sync_state = CASE WHEN sync_state IN ('none','missed') THEN 'syncing' ELSE sync_state END, sync_pct = GREATEST(sync_pct, $progress), sync_last_chunk_at = now()`. State changes write one `wa_number.sync_changed` audit row and one `emitChange('health')`. Progress is **monotonic** (`GREATEST`), so out-of-order chunks never move the bar back. `done` is decided by the watchdog (§6.4), not by the chunk, because chunks can arrive after the one with progress 100.

### 7.4 Echo (message sent from the Business app)
`smb_message_echoes` → `recordMessageTx(origin 'app', direction 'out', customerPhone = to)`; if it arrived first and the history copy comes later (or the reverse), the merge rules of §5.5 make one row with `origin app` and the earliest-written `ts`.

### 7.5 Unknown number / unknown WABA
`route…` returns nothing → the change is skipped with `unknown_number` / `unknown_waba` in `error`; `processed_at` is set; nothing else is written.

### 7.6 Health event (inactivity example)
`account_update` + `PARTNER_REMOVED` + `disconnection_info.reason PRIMARY_INACTIVITY` → `routeByWaba(entry.id)` → numbers of that WABA (one project, else `ambiguous_waba`) → `withSystem(projectId)` tx: for each such number `UPDATE wa_numbers SET health='needs_attention', health_reason='inactivity', health_at=now()` **only if it changes**; `audit wa_number.health_changed`; `aggregateIntegrationHealth` (worst number wins) → `integrations.status` and `note` (an English sentence from `healthNote(reason)`, no PII); `emitChange('health')`; after commit `alerts.ts`. Numbers on **other WABAs** of the client are untouched; chats stay readable (no data is touched).

**F14a interface** (exact):
```ts
// modules/whatsapp/health.ts (exported through whatsapp/index.ts, wired in hub/registry.ts)
export type WaHealth = { status: 'connected' | 'needs_attention' | 'broken' | 'not_connected'; note?: string };
/** DB only, cheap, safe every 5 min. Aggregates wa_numbers.health, adds token expiry (expires_at ≤ 7 d → needs_attention 'token_expiring', past → broken 'token_expired'). No Graph call. */
export function whatsappHealth(integrationId: string, now?: Date): Promise<WaHealth>;
/** Graph probe, for F14a to call about once an hour per integration (NOT every 5 min): per WABA token decrypt → debugToken (valid, still has whatsapp_business_management on the WABA) → per number getPhoneNumber (is_on_biz_app still true). Applies transitions through applyHealthEvent and returns the new aggregate. Skips (returns current) when the integration has no token row (seed data) or mode ≠ 'live'. */
export function whatsappRefresh(integrationId: string, deps?: { now?: Date }): Promise<WaHealth>;
```
F14a's cron: `status = await adapter.health(id)`, write `integrations.status/note` only if changed, `emitChange('health')`, `notify` (already done by `applyHealthEvent` for WhatsApp; F14a must not double-notify: it notifies only when `health()` changed the status itself, i.e. for the token-expiry case; documented in the F14a spec note T13).

Implemented (deviation from the snippet above, T13): both functions take `{ projectId, integrationId }`, because an integration is a tenant row. `whatsappHealth` does not write `integrations.status`.

### 7.7 Probe error mapping (`whatsappRefresh`, A11: guesses)
| Graph result | New health | reason |
|---|---|---|
| `GraphError` rejected, code 190 | broken | `token_rejected` |
| rejected, code 10 or 200–299, or code 100 + subcode 33 | broken | `permission_removed` |
| `debugToken.isValid = false` | broken | `token_rejected` |
| valid token but the WABA is missing from `granular_scopes.whatsapp_business_management.target_ids` | broken | `permission_removed` |
| `getPhoneNumber.isOnBizApp = false` | needs_attention | `disconnected` |
| `GraphError` unavailable (timeout/5xx) | **no change** (Meta's trouble, not the client's); logged | none |

### 7.8 Mapping of `account_update` (A9)
| Event | Health | Reason | Alert |
|---|---|---|---|
| `PARTNER_REMOVED` + `ACCOUNT_DISCONNECTED` | needs_attention | `disconnected` | yes |
| `PARTNER_REMOVED` + `USER_RE_REGISTERED` | needs_attention | `re_registered` | yes |
| `PARTNER_REMOVED` + `CHANGE_NUMBER` | needs_attention | `number_changed` | yes |
| `PARTNER_REMOVED` + `BUSINESS_DOWNGRADE` | needs_attention | `downgraded` | yes |
| `PARTNER_REMOVED` + `PRIMARY_INACTIVITY` | needs_attention | `inactivity` | yes |
| `PARTNER_REMOVED` + `COMPANION_INACTIVITY` | needs_attention | `companion_inactivity` (conservative; docs ambiguous on impact) | yes |
| `PARTNER_REMOVED`, no `disconnection_info` | needs_attention | `disconnected` | yes |
| `ACCOUNT_OFFBOARDED` | needs_attention | `offboarded` | yes |
| `ACCOUNT_RESTRICTION`, `ACCOUNT_VIOLATION`, `DISABLED_UPDATE` | needs_attention | `restricted` (payload unknown; event name decides) | yes |
| `ACCOUNT_DELETED` | broken | `deleted` | yes |
| `ACCOUNT_RECONNECTED`, `PARTNER_ADDED` | recovery to `connected` **only** if the current reason is one of `disconnected, re_registered, number_changed, offboarded, inactivity, companion_inactivity, restricted` | cleared | no |
| any other event | none (logged by name) | | no |

### 7.9 Sync request (`requestHistorySync`)
1. `routeById` → project; number not `none`/`syncing` or `sync_history_at` set → return.
2. `now >= onboarded_at + 24h` and no accepted history request → `missed` (as §6.4), return.
3. Worker env: Meta and keyring present, else `reportError` fingerprint `wa.sync:not_configured` once and return (the sweep retries).
4. `withSystem(projectId)`: load the integration and the **token row for `account_ref = number.waba_id`**; `openToken(ring, …, aad = integration_tokens:<projectId>:<integrationId>:<wabaId>)`. Plaintext lives in this function scope only: not logged, not stored, not passed to any job, error, or audit.
5. Contacts step if `sync_contacts_at IS NULL`: set `sync_attempt_at = now()` (commit), `requestSmbSync(…, 'smb_app_state_sync')`, then set `sync_contacts_at` (+ log `request_id`, which is not PII).
6. History step if `sync_history_at IS NULL`: same with `'history'`; on success set `sync_history_at = now()`, `sync_state = 'syncing'` (audit + `emitChange('health')`).
7. **Crash resume**: `sync_attempt_at` set but the accepted marker NULL → POST again. A **4xx rejection on such a repeat** is treated as "already accepted" (the first POST probably reached Meta before our write), logged with `graphCode`, markers set. A 4xx on a **first** attempt is a real failure: `requested failed` → job fails → retried (3×, 60 s backoff); after exhaustion `reportError`. A `GraphError unavailable` throws (retry). The repeat-error code is a guess (A8) and is recorded at the first real connect (§10).
8. The handler takes `now` as a parameter (`requestHistorySync(numberId, now = new Date())`) so the 24 h tests use a fake clock without touching pg-boss.

**"Reconnect needed" requires of the user:** disconnect the number in the WhatsApp Business app (Settings → Account → Business Platform → Disconnect) and run the **same QR wizard step** again; `connectWhatsApp` upserts the same row (`number` matched by `phone_number_id` or `phone_e164`), restarts `onboarded_at`, and enqueues a new sync (A8: Meta requires offboarding and redoing the flow to sync again; whether Meta accepts a re-onboard without the manual disconnect is **unverified**).

---

## 8. Security design

- **Tokens**: decrypted only in `sync.ts` and `health.ts` (the "adapters"), in the worker, inside the function that makes the Graph call. `openToken` failure → one generic error, no value. The message path (`payload.ts`, `process.ts`, `record-message.ts`, `history.ts`, `route-number.ts`, `webhooks/*`) imports neither `lib/crypto`'s `openToken` nor `integrationTokens` (static test, §9.4). The worker env already has `META_APP_ID`, `META_APP_SECRET`, `TOKEN_ENC_KEY`.
- **Cross-project read**: only the `wa_numbers_route` policy (SELECT, system role, no project context). All writes after routing run under `withSystem(<projectId>)`, so RLS still confines every write to that project. The `webhook_events` row's `project_id` is informational.
- **Signature**: F3a verifies it before anything is stored. `webhook.process` trusts only stored rows. A row from a forged sender cannot exist.
- **PII / logs**: §4.2. The raw `payload` stays in the database (system-only grants, pruned 30 days after processing; unprocessed never pruned). Audit meta: ids and reason codes only, `redactRecord` applies. Email bodies: no phone, no name, no text. `error_log` messages and `reportError` fingerprints contain codes, counts, field names.
- **Client isolation**: client users read conversations and messages through RLS (`read`) and the F3c read functions (strict shapes: no owner, stage, notes, wamid, WABA/phone-number ids). `waNumber` stays client-safe (health reason codes only).
- **Rate and size**: the route caps the body at 5 MiB; a row of 1000 changes is processed per unit; the lease and heartbeat bound the work; `meta.sweep` takes at most 100 rows per run.
- **No sending**: `graph.ts` gains only `smb_app_data` (a read/sync request) and a GET; there is no message-send call anywhere (a test greps for `/messages` POST).
- **Dependency check**: no new package.

---

## 9. Test plan

All Vitest in `api/`; fixtures are hand-built (§9.1). Everything goes through `app.inject` (route → row → queue stub) and the worker handlers called directly (`processWebhookRow`, `requestHistorySync`, `watchSyncs`, `sweepUnprocessed`) with injected `now` and a stubbed Graph (`setGraphFetch`).

### 9.1 Fixtures (`api/tests/fixtures/whatsapp/`, README updated: **hand-built, not recordings**)
New webhooks (valid fake UAE numbers `+971 50 000 0001…`: checked valid with `libphonenumber-js`; the old `+1 555 010` numbers stay for F3a tests only):
- `history-chunk-1.json`, `history-chunk-2.json`, `history-chunk-3.json` (phases 0, 1, 2; `chunk_order` 1..3; `progress` 30/70/100; three customers; one customer with 2 messages; includes a `media_placeholder`; a group-like thread with a non-numeric id; a thread without `id`; a message the live fixtures also carry)
- `history-media-followup.json` (the media object for the placeholder message)
- `history-declined.json` (error 2593109)
- `history-error-other.json` (unknown error code)
- `echo-known.json`, `echo-unknown-number.json`, `echo-same-as-history.json` (same wamid as a history message)
- `messages-known-open.json`, `messages-unknown.json`, `messages-known-closed.json`, `messages-two-numbers-same-customer.json` (second `phone_number_id`), `messages-statuses.json`, `messages-reaction.json`, `messages-media.json`, `messages-unknown-type.json`, `messages-no-phone.json`, `messages-edit-revoke.json`
- `batched-1000-changes.json` generated at test time (not a file) to prove per-unit processing
- `state-sync-add-existing.json`, `state-sync-remove.json`
- `account-update-primary-inactivity.json`, `account-update-companion-inactivity.json`, `account-update-account-disconnected.json`, `account-update-offboarded.json`, `account-update-reconnected.json`, `account-update-restriction.json`, `account-update-deleted.json`, `account-update-unknown-waba.json`, `account-update-no-disconnection-info.json` (the existing `account-update-partner-removed.json` stays)
- `unknown-number.json`, `object-page.json`, `bad-envelope.json`, `unknown-field.json`
Graph:
- `smb-app-data-ok.json`, `smb-app-data-error-4xx.json` (invented code, labelled), `phone-number-coex.json`, `phone-number-not-on-app.json`, `debug-token-lost-waba.json` (valid token without the WABA scope), `error-token-190.json`, `error-permission-200.json`
Each file's first key or the README labels it hand-built. `.gitattributes -text` already preserves bytes.

### 9.2 Unit (no DB)
`payload.ts`: every shape, every skip reason, `tsToIso` bounds, `customerPhone` (valid UAE, Morocco, garbage, group id), `mapType` table, caption capping, passthrough of unknown keys. `health` mapping tables (§7.7, §7.8). Sweep and watchdog predicates as pure functions where possible.

### 9.3 Integration (Docker Postgres, `app.inject` + handlers)
- **Idempotent shuffled replay** (the headline test): build the set {history chunks 1–3, media follow-up, live messages, echoes (incl. one sharing a wamid with a history message), duplicates of each}; run in 25 random orders (seeded PRNG, seed printed) and once in the natural order; compare the final state (messages `(wa_message_id, direction, origin, type, text, ts)`, conversations, contacts, leads, `last_*_at`, `sync_pct`) between runs: identical. Origin of the shared message is `app`/`customer`, never `history`, in every order.
- **Linking** (§5.5): unknown number → contact + `whatsapp` lead + `new_lead` bell + conversation + message, one transaction (kill the transaction after the lead insert with an injected throw: message **and** lead both absent); known number with open lead (statuses new, mql, sql) → no new lead, no `lead.merged` event, `leadId` = the open lead; known with only a `not_qualified` lead → **new** lead; `is_test` lead ignored for matching; two numbers of one client, same customer → one contact, two conversations; history for an unknown number → contact + conversation, **no lead, no bell, no owner assignment**; echo to unknown number → no lead; backfill mode makes zero `lead.*` audit rows and zero `notifications`.
- **Webhook rows**: unknown number → processed, `error unknown_number`, **no contact/lead/message created**; `object: page` → processed with `object_not_handled:page`; bad envelope; unknown field; unknown WABA; ambiguous WABA (two projects) writes nothing + alert; second delivery of the same row (processed) → handler no-ops; two concurrent `processWebhookRow` calls on one row → one set of messages (lease); job failure releases the lease (second attempt proceeds); crash simulation (lease left, `claimed_at` 20 min old) → reclaimed; 1000-change batch with one throwing unit → earlier units persisted, row unprocessed, retry completes with `duplicate` counts.
- **Sweep**: row unprocessed 11 min old with no lease → re-queued once with a new singletonKey; row 5 min old → untouched; row with a live lease → untouched; row swept 10 min ago → untouched; `sweep_count 10` → not re-queued and one `meta.sweep:stuck` report with a count; processed rows never touched; a row whose first job "failed" and whose retry in the same hour gets `null` from `send()` is recovered by the sweep (simulate by marking the singleton as taken).
- **History sync** (fake clock): connect → `wa.history.sync` enqueued after commit and never inside the transaction; `requestHistorySync` sends contacts then history (body `{ messaging_product: 'whatsapp', sync_type }`), markers set, state `syncing`; token opened with the right AAD and never appears in any captured log line, audit row, error, or job payload; second call no-ops; crash between request and marker (stub throws after POST) then re-run with a 4xx → markers set, state `syncing`; first-attempt 4xx → job fails; **24 h**: `onboarded_at + 24h − 1 s` requests, `+24h` → `missed` with no Graph call; stall: `syncing`, pct 40, last chunk 12 h 1 min ago → `missed`; late chunk after `missed` → processed, state `syncing`; pct 100 + quiet 10 min + no unprocessed history rows → `done`; unprocessed history row present → stays `syncing`; progress monotonic under shuffled chunk order; declined → `declined`, audit row, no messages.
- **Health**: `account-update-primary-inactivity` → number `needs_attention/inactivity`, integration `needs_attention` with a note, `wa_number.health_changed` audit (system actor), `health` change row, `connection_issue` bell for managers, super admin and the client user, **one** alert email to `ALERT_EMAIL` and one per client user, bodies contain no phone/name/text (grep the rendered mail); replay the same event → **no second alert** (no transition); two events within the flap limit → third suppressed; **lost permission on one number**: client with numbers N1 (WABA 1) and N2 (WABA 2): `whatsappRefresh` with `debug-token-lost-waba` for WABA 1 → N1 `broken/permission_removed`, **N2 untouched** (`connected`, same `health_at`), N1's existing chats still readable (`read` functions return them), integration status = `broken` (worst); recovery event (`ACCOUNT_RECONNECTED`) → `connected`, no email; unavailable Graph (5xx/timeout) → no change; seed integration without token → `whatsappRefresh` returns current state with no Graph call.
- **Reconnect path**: `connectWhatsApp` on a `needs_attention`/`missed` number resets health, sync columns, `onboarded_at`, and enqueues a sync.
- **Read functions** (§11): client user of A gets A's chats only; `waChatSummary` strict (adding a key fails); never contains owner, stage, notes; `lead` null for history-only chats; paging stable under equal `last_message_at`.

### 9.4 RLS and structure
- `tests/rls/wa-numbers.test.ts` is **updated**: the existing "system role for A cannot see B's numbers … `withSystem(null)` is `[]`" assertion changes: `withSystem(null)` now **can** `SELECT` numbers (the new policy), `withSystem(A)` still sees only A's; `withSystem(null)` **cannot** `UPDATE`, `INSERT` or `DELETE` a `wa_numbers` row (policy is SELECT only); `app_user` (client and staff) is **not** widened (client A still cannot see B's number); `app_user` cannot read `webhook_events` / `integration_tokens` (unchanged).
- `tests/rls/structure.test.ts`: `CLIENT_ACCESS` unchanged (20 tables); add an assertion that the only policies on `wa_numbers` beyond the four tenant ones are `wa_numbers_route`.
- `tests/rls/no-raw-pool.test.ts` pattern: new static test `tests/security/wa-boundaries.test.ts`: (a) only `modules/whatsapp/route-number.ts` calls `withSystem(null` together with `waNumbers`; (b) the message-path files do not import `openToken`, `integrationTokens`, or `graph.ts`; (c) no `fetch`/Graph `/messages` POST anywhere in `modules/whatsapp`; (d) no `console.` or logger call in `payload.ts`/`record-message.ts`/`history.ts` interpolates a variable named `text|body|phone|wa_id|name`.
- Log hygiene runtime test: run the shuffled replay with a capturing logger and assert no captured string contains any phone digits, contact name or message body from the fixtures.
- **Route/guard structure**: F3b adds **no HTTP route**, so `tests/http/guard.test.ts` needs no change; a test asserts the route list is unchanged (guards against an accidental route) and that `routes/webhooks/meta.ts` still stores before any parsing step beyond the signature.

### 9.5 Migration tests
- Existing `journal-order.test.ts` (strictly increasing `when`) keeps running; **add** (a) the new entry's `when` is `> 1795805727868` and `> every earlier entry` (explicit named assertion for 0009); (b) every journal tag has `meta/<idx>_snapshot.json` (fails today for 0008: fixed in T0); (c) "migrate after 0008": a scratch database migrated to 0008 with the real journal truncated, then `runMigrations` applies 0009 (columns, `declined` enum value, `wa_numbers_route` policy, indexes exist); (d) backfill: seed a conversation with in/out messages before 0009 and assert `last_inbound_at`/`last_outbound_at` after; (e) existing numbers get `health 'connected'` and untouched `sync_state`.

---

## 10. Manual checklist for the first real connect (when Tech Provider status and a test phone exist; production, SELECT-only, scrubbed; same rules as F3a §9.5)

Record (scrub phones, names, texts to fake values; keep keys, nesting, ids' shape) and replace the matching hand-built fixture, renaming it `recorded-*` and updating the README:
1. `POST /<phone_number_id>/smb_app_data` response for both `sync_type` values, and the **error** of a repeated request (A8: gives us the real code for the §7.9 rule).
2. All `history` chunks of a real sync: count, `phase`, `chunk_order` order of arrival, `progress` values, `threads[].id` presence, `history_context`, media placeholders and the follow-up media webhook (does its `id` equal the placeholder wamid? A5), group chats present or not, size in bytes of the largest body (5 MiB limit), time from request to the last chunk.
3. `smb_app_state_sync` real payload (A7).
4. A live customer text, a media message, a reaction, an edit and a revoke (Q6), `statuses[]` if any appear.
5. An echo of a message sent from the Business app, and its relation (ordering, same wamid?) to the history copy of the same message (A15).
6. `account_update` after: disconnecting in the app (`PARTNER_REMOVED` + `disconnection_info`?), reconnecting (`ACCOUNT_RECONNECTED` / `PARTNER_ADDED`), and (if reachable) restriction events (A9). Inactivity (~14 days) cannot be waited for inside the demo window: it stays fixture-verified, labelled so in the hub.
7. `GET /<phone_number_id>?fields=id,is_on_biz_app,platform_type` and `debug_token` for a coexistence token (A11): what a revoked token and a removed permission actually return (revoke the app in the business's Facebook settings on the test account).
8. The `declined` path: connect once answering "do not share history" and record the error (A6).
9. Check against the fixtures the assumptions of §0 and tick or amend each ID in this file.
10. Inspect with SELECT: one `wa_messages` row per wamid, conversation counts, `sync_state` transitions in `audit_log` (`wa_number.sync_changed`), no lead from history (Q1), `webhook_events.error` values, no unprocessed rows after 15 minutes.
11. Clean up as F3a §9.5 step 15 (delete test clients; the 24 h sync window is single-use, so schedule this with the pilot number after the test number run).

Until this is done the WhatsApp registry entry stays `release: fixture` (the F14b hub shows the card behind the "Under development" mask), and F3b's tracker items stay below 100 % for the live parts.

---

## 11. What F3b leaves ready for F3c, F13a, F12

**F3c (inbox), `modules/whatsapp/read.ts`, no routes** (F3c adds them with its UI):
```ts
listChats(session, projectId, q: { numberId?: string; search?: string; unreadOnly?: boolean; cursor?: string; limit: number })
  → waChatsPage   // order last_message_at desc, id desc (keyset); search = contact name ILIKE or phone prefix; unreadOnly uses wa_conversations_unreplied_idx as the "waiting" proxy until F3c's own read-state table
getThread(session, conversationId, q: { before?: string; limit: number }) → waThreadPage   // newest first, page upward; day separators are the UI's job
listNumbersWithHealth(session, projectId) → waNumber[]   // existing listWaNumbers, now with health
```
- Client-safe: runs through `withTenant`, reads only `wa_*`, `contacts` (name, phone), and `leads.id/status` for the contact's **open** lead; never `owner_id`, `stage_id`, `notes`, tasks, events, wamid, WABA ids. The same function serves staff and client roles (the shape has nothing staff-only); assignment and notes come from the lead drawer (F4b/F3c) and are not in these shapes.
- A history-only chat returns `lead: null` (Q1): F3c disables the MQL/SQL buttons and shows "No lead yet".
- A chat on a number whose `numberHealth` is not `connected` stays readable; F3c shows the banner (spec edge case).
- "Unread" read-state per user is **F3c's table** (`wa_conversation_reads`); the indexes it needs exist: `wa_conversations_project_last_idx`, `wa_conversations_unreplied_idx`, `wa_messages_conversation_ts_idx`.
- Refresh: `emitChange('message', projectId, conversationId)` rows exist (kind `message`, `refId` = conversation id) for the events endpoint.

**F13a / F12 (first reply, no-reply alert)**
- `wa_conversations.last_inbound_at` / `last_outbound_at` and the partial index answer "conversations whose last inbound has no later outbound and is older than N minutes" without scanning messages: `WHERE last_outbound_at IS NULL OR last_inbound_at > last_outbound_at`, then `last_inbound_at < now() - N`.
- First reply: Q4. With John's `markFirstReply` F3b sets `leads.first_reply_at`; without it, F13a can compute per lead `min(ts)` of `direction 'out'` messages on the contact's conversations after the lead's `created_at` (index `wa_messages_conversation_ts_idx`). Business hours handling stays in F12/F13a.
- F12 `automation.timer` is created by John's lead code; F3b emits no timers.

---

## 12. Build order (small commits on `master`; `git pull --rebase` then `node scripts/verify.mjs` before every push; prefix `F3b:`)

| Step | Commit | Acceptance to tick |
|---|---|---|
| — | `node scripts/track.js F3.4 --status now --pct 0 --note "ingest and sync work started"` | |
| T0 | pre-flight (no F3b code): Q9 answered, F14b/F7/F8a pushed or rebased; run `pnpm db:generate` on a clean tree; if non-empty, commit the missing `0008_snapshot.json` (`db:` commit, John told) + snapshot-per-journal test | `db:generate` is a no-op; journal tests green |
| T1 | `contracts: waSyncState declined, recordMessage leadId nullable, waNumber health, chat shapes, connection_issue template, meta.sweep job, wa_number audit actions` (+ sync script; John told first) | both apps typecheck; web copy in sync |
| T2 | `F3b: wa_numbers health and sync columns, routing policy, webhook lease columns` (schema + migration 0009 + `when` test + backfill test + RLS test updates) | migration tests (§9.5), RLS suite (§9.4) green |
| T3 | `F3b: valid-number fixtures, labelled hand-built` (§9.1 + README + helpers) | fixtures parse in the payload tests |
| T4 | `F3b: payload parsers and type mapping` (`payload.ts` + unit tests) | §9.2 payload cases |
| T5 | `F3b: recordMessage with linking` (`route-number.ts`, `record-message.ts`) | F3.5: unknown / known-open / known-closed, same-transaction rollback, two numbers one contact, merge rules |
| T6 | `F3b: webhook.process handler` (`webhooks/process.ts`, `dispatch.ts`, `whatsapp/process.ts`, worker job, registry, queue policy) | F3.4: live + echo through `app.inject` → worker; unknown number/object/envelope; lease; per-unit partial failure → `track.js F3.4 --pct 60` |
| T7 | `F3b: sweep for unprocessed webhook events` (`meta.sweep` cron, `sweep.ts`) | §9.3 sweep cases |
| T8 | `F3b: history chunks and contacts name fill` (`history.ts`, `applyStateSync`) | F3.3 part: progress monotonic, no leads from history, **shuffled replay idempotent** → `track.js F3.3 --pct 50` |
| T9 | `F3b: history sync request, watchdog and connect hook` (`graph.ts` additions, `sync.ts`, worker job, `service.ts` change) | 24 h fake-clock, crash resume, declined, stall, token never logged → `track.js F3.3 --pct 80` |
| T10 | `F3b: number health, probe and connection alerts` (`health.ts`, `alerts.ts`, email template, audit actions) | F3.8: inactivity alert + email, lost permission on one number, recovery, flap guard → `track.js F3.8 --pct 80` |
| T11 | `F3b: hub adapter health hooks and number list status` (registry, web number list, strings; brand skill read first; RTL checked) | hub shows per-number state; one primary red button; `track.js F3.8 --pct 90` |
| T12 | `F3b: chat read functions for the inbox` (`read.ts` + client-safe tests) | §9.3 read tests; F3c unblocked |
| T13 | `docs: F3b contracts, sync design, spec deviations` (CONTRACTS change line + §3/§4/§5, ARCHITECTURE §5 jobs table and §7 WhatsApp paragraph, F3b spec: cursor wording (Q8), 24 h meaning, history creates no leads; F14a spec note on double-notify; `worker/registry.ts` stale `F3e` comment fixed) | code complete: `track.js F3.3 --pct 90`, `F3.4 --pct 90`, `F3.5 --status done --pct 100` (fixture-verified), `F3.8 --pct 90 --note "live parts need real connect"` |
| T14 | manual first real connect (§10) → `recorded-*` fixtures + assumptions ledger updated | spec acceptance bullets 1, 2, 4 on real Meta; then `--status done --pct 100` for F3.3, F3.4, F3.8 |

Acceptance mapping (spec bullets → steps), ticked 28 Nov 2026 on fixtures only. Nothing here was checked against a real Meta account. The registry stays `release: fixture` (the hub shows no Live label for WhatsApp).

- [x] Unknown number creates contact + lead; a known number attaches to the open lead; history and a business-first chat create no lead (T5). F3.5 done.
- [x] Both sides live, and a duplicate delivery does not duplicate the message (T5, T6). Real traffic is T14.
- [x] History once, groups excluded, a crashed request retries, a missed request window shows Reconnect (T8, T9, T11). The "cursor stored" wording is withdrawn (Q8). Real 6-month import is T14.
- [x] Disconnect, lost permission or inactivity → Needs attention, one alert email, reconnect path (T10, T11). A real disconnect is T14.
- [x] `worker/registry.ts` no longer says `F3e`. The slots were filled when the F3b handlers were registered; the stale comment was already gone at T13.

"After this spec: record screencasts and App Review" is a Meta task, not code. T14 (plan §10) is not started.

Estimated size: **15 steps** (T0 to T14), 13 code/doc commits plus pre-flight and the manual run; about 2 working days of code at Claude Code speed (D10 to D11) if Q9 is settled and nothing else blocks; T14 waits for Meta access and a test phone.

---

## 13. Risks and open questions

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| R1 | Every Meta shape is unverified (§0), the payload fixtures are hand-built | A real payload may not parse; items are skipped, not crashed | Per-item `safeParse` + counted `skipped_items`; unknown keys passthrough; T14 re-records; the hub label stays "Fixture-verified" |
| R2 | Meta's 24 h window is for the request; chunk arrival time unspecified | Watchdog may mark `missed` too early or too late | 12 h stall rule, late chunks still processed; tune after T14 |
| R3 | New identity model (BSUID/username) can omit phone numbers (A14) | Chats without a phone are skipped (`no_phone`), invisible to the CRM | Counted and visible in `webhook_events.error`; supporting BSUID is an Extra and needs a contact-key decision |
| R4 | Fixture phones `+1 555 010 xxxx` are invalid for `libphonenumber-js` (checked) | `ingestLead` would give a phone-less contact; linking tests would silently pass for the wrong reason | New fixtures use valid fake UAE numbers; a test asserts every fixture phone is valid |
| R5 | Project row lock serialises one client's recording | A very large history for one client delays its live leads by milliseconds per thread | Per-thread transactions; lock held per unit only |
| R6 | `wa_numbers_route` lets any `withSystem(null)` code read all numbers | Wider read than before | Single reader file + static test; SELECT only; no tokens in the table |
| R7 | The repeat-request error code is unknown (A8) | A crash between Meta accepting and our marker could mark a sync failed | 4xx on a repeat attempt = "already accepted"; verified at T14 |
| R8 | Revoked/edited customer messages are ignored (Q6) | A deleted message stays visible | Open question; Extra if wanted |
| R9 | `integrations.note` is an English sentence (hub card), not a key | Not translatable at the D18 batch | Per-number `health_reason` codes are translatable (number list); hub note keys are a follow-up for F14b |
| R10 | Disconnected-number messages are recorded (D6) | A client that revoked consent could still have in-flight messages stored | Meta stops delivery on disconnect; documented; reversible by a one-line guard |
| R11 | `webhook.process` backlog from F3a (rows stored while the slot was empty) hits the worker at once on first deploy | Burst of jobs | Sequential `batchSize 1`; idempotent; unprocessed rows are processed oldest first by the sweep too |
| R12 | Local `master` is 12 commits ahead and the working tree has many uncommitted edits by others | Migration number clash, wrong base | Q9; T0; re-run `db:generate` after every rebase; never push a migration with a stale number |
| R13 | A history sync may be larger than 5 MiB per webhook | 413, Meta retries then drops | Watch in T14; raise the scoped body limit if seen |
| R14 | Inactivity early warning absent (Q5) | The client learns only when the link has dropped | Documented; bell + email on the event; hub note explains the 13–14 day rule |

Still open (non-blocking): AR/FR strings for the new keys and the email (D18 batch); whether John wants `markFirstReply` (Q4).

---

## 14. Cross-owner list ("tell before push")

| Who | What | When |
|---|---|---|
| **John** | `contracts:` commit: `recordMessageResult.leadId` nullable, `waNumber` health fields, `waSyncState` `declined`, chat shapes, `meta.sweep`, `connection_issue` template, two audit actions (his audit viewer filter list picks them up). Web copy regenerates | before T1 push |
| **John** | `leads/index.ts`: export `markFirstReply(tx, leadId, at)` (Q4), a small change in his module | before T6 (or decline) |
| **John** | F3c/F4b: a history-only chat has `lead: null` (Q1); MQL/SQL marking and the lead drawer must handle "no lead yet" | before F3c |
| **John** | Seed (`db/seed.ts`, `seed/*`, locally modified, not mine): new columns have defaults; set `health` and the two conversation columns for new demo data | informational |
| **John (F8a owner)** | migration **0008 has no snapshot**; I add `0008_snapshot.json` (T0) | before T0 push |
| Alex (own files, no one else) | `worker/registry.ts`, `lib/queue/policy.ts`, `lib/email/templates/*`, `integrations/hub/registry.ts` (F14b), `web/src/components/integrations/*`, `web/messages/en/integrations.json`, `modules/whatsapp/*`, `modules/webhooks/*`, `contracts/{jobs,whatsapp,audit,common}.ts` (shared contract files: John told) | — |
| F14a (Alex, later) | `adapter.health` / `adapter.refresh` semantics (§7.6: refresh about hourly, do not double-notify) | T13 spec note |
| Nobody else | `app.ts`, `db/schema/index.ts` (barrel untouched), `lib/tenant`, `lib/crypto`, `contacts/*`, `notifications/*`, `ingest.ts` (used as is) | — |

---

## 15. Sources

- Coexistence onboarding (24 h rule, `smb_app_data`, `history`, `smb_app_state_sync`, `smb_message_echoes`, error 2593109, edit/revoke): https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users (read 2026-11-28; second-hand field lists; open it before T4)
- `account_update` reference (event names, `disconnection_info.reason`, `PRIMARY_INACTIVITY` about 14 days, `COMPANION_INACTIVITY` about 30 days): https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/account_update
- `smb_app_data` Graph reference: linked from the onboarding page, **returned 404 on 2026-11-28**; shape taken from the onboarding page only
- Webhook endpoint (retries 7 days, batching up to 1000, signature): https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
- F3a plan §12 sources (Embedded Signup v5, `debug_token`, versions) and the repo files read: `api/src/modules/{whatsapp,webhooks,leads,contacts,notifications,integrations/hub}`, `api/src/worker`, `api/src/lib/{queue,tenant,email,errors}`, `api/src/db/migrations` (0002, 0005, 0007, 0008, journal), `api/tests/{fixtures/whatsapp,helpers,rls,db}`, `web/src/components/integrations`
