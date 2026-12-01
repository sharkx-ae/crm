# F3c · Technical plan: WhatsApp inbox screen (F3.6, F3.7)

Owner: Alex (spec header: full stack) · Written D11 (Sun 29 Nov 2026) · Inputs: CLAUDE.md, [F3c spec](F3c-inbox-ui.md), [F3b plan](F3b-technical-plan.md) and [spec](F3b-whatsapp-sync.md), [F3a plan](F3a-technical-plan.md) (format model), PRD F3/F4, F4b spec and plan, CONTRACTS, ARCHITECTURE §4/§5/§7/§8, ORDER, F14a, brand skill + `tokens.json`, mockup `viewInbox` (UI truth, git-ignored), and the repo as read on 29 Nov: local `master` `f1ff912` (14 commits ahead of `origin/master` `61a89bc`; migration `0009` and every F3b commit are **local only**), with F3b's T8 to T11 files uncommitted in the working tree.

Rules this plan keeps: web (BFF, no DB) → api → service → db; browser never calls the api; tenant data only through `withTenant` / `withSystem`; no new dependency (no SWR, no virtual-list package, no trigram extension); no caching of tenant data; **no phone numbers, message bodies or search terms in logs, audit meta, alerts or error text**; the CRM never sends (no composer, no send route); client-safe projections field by field; one primary red button per view, SVG icons only, logical CSS only, strings in `messages/en/inbox.json`.

**Nothing here is verified against real WhatsApp data.** Everything is designed and tested against fixtures and synthetic seed rows. The first real connect (§13) is the only time real chats can be read.

---

## BUILD STATUS (updated 30 Nov 2026, after T10–T15 review fixes)

| Step | State | Commit |
|---|---|---|
| T1 contracts | done | `79bc39f` |
| T2 table, RLS, rate rules | done; the migration is **`0011_f3c_wa_conversation_reads`** (F3b took `0010_f3b_wa_pending_names` first) | `26072de` |
| T3 inbox test data, 10k plan helpers | done | `9c26c13`, `0743f38` (`likePattern`, `phoneDigits` exported from `leads/index.ts`, John told) |
| T4 list and summary | done | `d437975` |
| T5 thread | done | `a44ec67` |
| T6 mark read | done, audit `none` (Q1 answered as recommended) | `80ab05c` |
| T7 routes and isolation tests | done | `f284ebd` |
| T8 demo seed | done; review fix: the demo thread is its own history-only chat and no longer touches lead chats (it moved the Overview median) | `52a12fd`, `eae3e96`, fix `F3c: review fixes` |
| T9 data layer, BFF poll routes, store, poll hook | done; review fixes: mark-read now also lowers the summary unread count and the number chip; older thread pages send `before=` | `07d34d8`, fix `F3c: review fixes` |
| T10 page, list pane, tabs, chips, search | done (uncommitted); review fix: RSC snapshot + listLoading skeleton; search tooShort/broad | — |
| T11 thread pane | done (uncommitted); review fix: per-conversation mark-read; load-earlier IO stable | — |
| T12 details pane, stacked views | done (uncommitted) | — |
| T13 e2e and screenshots | done; stubbed inbox **3 passed / 1 skipped (AR off)** after UUID + snapshot fixes (uncommitted) | — |
| T14 notes writer (F3.7) | done; `GET/POST /leads/:id/notes`, sanitize, `rules.leadNote`, drawer section, expanded proofs (uncommitted) | — |
| T15 docs | done; CONTRACTS / ARCHITECTURE / F3c spec / F14a note; review.md updated (uncommitted) | — |
| T16 manual run on a real connect | open | — |

**Answers used:** Q1 `audit: 'none'`; Q2 build T14 here (staff notes in lead drawer); Q3 F3c owns the list and thread queries; Q4 baseline `GREATEST(marker, onboarded_at)`; Q5 bounded `ILIKE` (the 10k plan test is in the tree); Q6 Alex builds the whole feature.

**Verified:** `node scripts/verify.mjs --all` (api **1520** + web **925**/3 skipped); stubbed `inbox.spec.ts` 3 passed / 1 skipped; tracker F3.6/F3.7 at 100. **Not verified:** any real WhatsApp chat (T16 / §13); Arabic while AR is off; F1e audit viewer UI (api `auditPage` for `lead.note_added` proved).

**Review fixes (working tree, not committed):** store/workspace snapshot sync; valid fixture UUIDs + fake-api load parse; notes sanitize/rate/PII proofs; search UX; mark-read D4 tests; biome on touched files. Kept D4 mark-read behaviour.

**Next:** commit T10–T15 (John wiring in its own commits), then T16 when a real connect is available.

---

## NEEDS USER ANSWER (recommendation first; none blocks T0 to T8, Q1 and Q2 block T14 and the audit declaration of T6)

| # | Question | Recommendation | Rejected alternative |
|---|---|---|---|
| Q1 | **Does "mark chat read" write an audit row?** CLAUDE.md says every mutation gets `can()` + an audit row; `defineRoute` forces a `none \| one` declaration. `POST /notifications/read` declares `one`. | **`audit: 'none'`.** It is per-user UI state (no business data), it fires on every chat open (hundreds a day), and F3b D already skips audit for per-message volume. `audit_log` is the super admin's security trail; read-marker noise would bury it. The route comment states the reason. | `audit: 'one'` (new action `wa_chat.read`, entity `wa_conversation`, `meta {}`; costs one `audit_log` row per open, and the no-op re-mark still writes one). Switching later is one line plus one `knownAuditActions` entry. |
| Q2 | **Who builds writing internal notes (F3.7)?** F3c AC2 says notes are done "in the lead drawer (F4b)", but F4b built no note writer (only the contact profile *reads* `notes`; no route writes it; F4b plan lists notes under "F3c owns it"; F3c "Files touched" lists `src/modules/leads (notes)`). Without it F3.7 cannot be ticked. | **Build it here as the last optional block (T14), staff only, in the lead drawer, not in the inbox.** `GET/POST /leads/:id/notes` (`chat.note`), audit `lead.note_added`, text never in audit/logs. John is told: it adds a file in his module and a section in his drawer. Everything else in F3c ships without it. | Defer to an Extra (leaves F3.7 half done and AC2's first sentence untestable); or put a notes box in the inbox (breaks "the inbox shows neither"). |
| Q3 | **Overlap with F3b T12** (`listChats`, `getThread`, `listNumbersWithHealth`, not built yet). F3b's `listChats` has no per-user unread (it uses the unreplied proxy until "F3c's own table"), no per-row unread count, no message-text search, and `getThread` has no `projectId` parameter. | **F3c owns the chat list and thread queries** in `modules/whatsapp/inbox/*` (same owner, same module, no cross-owner boundary) and reads the F3b tables, indexes, strict shapes and `listWaNumbers` as its interface. **Ask F3b to shrink T12 to `listNumbersWithHealth` only**, or to keep `listChats`/`getThread` unused. Two list queries must not drift apart. | Wrap F3b's `listChats`/`getThread` (needs four changes inside them anyway: unread table join, row unread count, text search, project guard; the cursor encoding is unspecified in the F3b plan and still moving). |
| Q4 | **Unread baseline.** "Unread = inbound after the viewer's last open", but a chat never opened has no marker; 6 months of imported history must not light up. | **Baseline = `GREATEST(marker, number.onboarded_at)`.** History is older than `onboarded_at`, so it is never unread; live messages after onboarding are unread until opened. Known limit: a reconnect restarts `onboarded_at`, so live messages received before the reconnect in never-opened chats count as read (§4.3, R2). | "No marker = everything unread" (history floods the Unread tab and the badges); an extra `last_live_inbound_at` column maintained inside F3b's `recordMessageTx` (exact, but changes F3b code mid-flight and adds a migration). |
| Q5 | **Search over message text without `pg_trgm`** (no extension exists in the schema; adding one needs your OK). | **`ILIKE`, bounded:** name and phone always, message text from 3 characters, keyset page of 31, `statement_timeout 2.5 s`, 30 searches/min per user. T3 measures it at 10k conversations; **only if the text arm costs more than 400 ms there, I come back and ask for `pg_trgm`.** | Ask for the extension now (a new database dependency before any measurement). |
| Q6 | **Ownership contradiction.** The spec header says Alex builds F3c full stack; "Files touched" still lists John's paths (`inbox/*`, `components/inbox/*`, `src/modules/leads (notes)`, `messages/en/inbox.json`). | **One owner (Alex), full stack, as the header says.** The only John files touched are the one-line wiring and test-support edits in §14, each told first and in its own commit. The spec's "Files touched" is rewritten in T15. | Split web to John (adds a hand-off in the middle of a 2-day feature). |

Decided without asking (reasons in §1): the search term never goes in a URL or a log (BFF poll is a `POST`, `q` lives in client state); no auto-selection of the first chat (it would silently mark it read); "No open lead" for history-only and closed-only chats alike; no rail unread badge (not in the spec, an Extra).

---

## 1. Decisions settled (each: choice, rejected alternative, why)

| # | Decision | Rejected | Why |
|---|---|---|---|
| D1 | Read API = **four api routes** under `/projects/:projectId/inbox/*` (summary, chats, messages, read). Shapes reuse F3b's strict `waChatSummary` / `waChatMessage` and add `unreadCount`, a phone display string, and a `chat` header on the thread page. Same shape for staff and client: it contains nothing staff-only. | Separate staff and client shapes (nothing differs); one fat route (poll cost and cache-ability of nothing). | §5. |
| D2 | **Per-user read marker table** `wa_conversation_reads (conversation_id, user_id) → last_read_at`, `client_access write` with `user_id = app_user_id()`. Unread is computed on read, never stored as a counter. | A counter column per conversation (not per user); fan-out counters per user written on every inbound message (N writes per message, races with ingest). | §4. |
| D3 | **Mark read sends a watermark, not "now":** the `ts` of the newest message the viewer has on screen; server stores `GREATEST(old, LEAST(sent, conversation.last_message_at))`. | `last_read_at = now()` (a message that arrives between the page read and the write is marked read unseen). | The race in §4.4. |
| D4 | **When "open" marks read:** thread visible + tab visible + bottom sentinel in view, debounced 800 ms, and only when the chat has `unreadCount > 0` (no writes for chats already read). | On thread open regardless (clears unread while the tab is hidden or the new messages are scrolled out of view); on every poll (write storm). | §4.5. |
| D5 | **Polling now:** one BFF `POST /api/projects/[projectId]/inbox` every 5 s while the tab is visible (F14a target ≤ 5 s on inbox), one request in flight, paused when `document.hidden` or a dialog holds the refresh, immediate on focus/visible, error backoff 5→10→20→40→60 s, 429 honours `retryAfterSec`, ±10 % jitter. | `router.refresh()` every 5 s like Leads (re-renders the whole server tree, fights the client-held pages of an upward-paginated thread); a new dependency (SWR). | §9. |
| D6 | **Swap seam for F14a:** components only know `InboxSignal` from a `SignalSource`. `pollingSource` fires `{conversationIds:'all', summary:true}` on a timer; F14a adds `eventsSource` that maps change_feed `message` rows (ref = conversation id) to ids. | Components calling `fetch` on a timer. | §9. |
| D7 | **Search term stays out of URLs and logs:** BFF poll/more routes are `POST` with a JSON body; `q` is client state, not `?q=`. The api GET carries `q` in its query (the api request logger already strips the query string, `lib/http/plugin.ts`). | `?q=` in the page URL as Leads does (access logs and proxies would hold customer names and phones). | PII rule; costs one `useState`. |
| D8 | **Server Component loads first paint; client owns what follows.** Page fetches summary + chats page 1 + newest thread page in parallel; the client store merges polls and older pages; each payload carries `servedAt` and the newest wins (also handles `router.refresh()` from `MarkControl`). | Fully client-fetched inbox (blank first paint, extra round trip). | §8. |
| D9 | **No auto-select** of the first chat on desktop; the thread pane says "Select a chat". | Mockup's `list[0]` auto-select. | It would mark that chat read as a side effect of loading. |
| D10 | **Message text is plain text, not autolinked.** `dir="auto"` per bubble (Arabic and English mix). | Autolinking customer URLs (phishing surface, rel/noopener rules, not in the spec). | Safe default; links are an Extra. |
| D11 | **Origin display:** direction decides the side; outgoing bubbles carry "Sent from the WhatsApp Business app" (mockup); `history` origin renders like any message (no per-message badge). | A badge on every history message (thousands of badges). | Noise; origin is not information the reader acts on. |
| D12 | **Media = typed placeholder**: local SVG icon + localized type label + the stored caption if any (F3b D7) + "Open it in the WhatsApp Business app". | Download/preview (SOW out of scope, no media storage in F3b). | Spec. |
| D13 | **Lead link:** `lead` = the contact's **open** lead (newest non-test lead with status ≠ not_qualified), else `null`. Buttons act on it; `null` → buttons disabled with "No open lead yet. A new message from this contact opens one." | Show the latest closed lead and let it be re-marked; distinguish never-had vs closed-only (extra join and contract field for the same user action). | F3b Q1/linking rule; the next inbound message creates the lead. |
| D14 | **Search = contact name, phone digits, message text** (`ILIKE`, escaped); counts ignore search. | `pg_trgm` GIN (needs an extension; Q5). | §6. |

---

## 2. Current state vs target

| Item | Exists? | Action |
|---|---|---|
| `wa_conversations`, `wa_messages` + `last_inbound_at`/`last_outbound_at` + indexes `wa_conversations_project_last_idx (project_id,last_message_at)`, `wa_conversations_unreplied_idx`, `wa_messages_conversation_ts_idx (conversation_id,ts)` | yes, **migration 0009, local only** | Read-only use. No change to them. |
| Per-user read marker | **no table anywhere** (`notifications.read_at` is the bell, unrelated) | New table, migration `0011` (§4) |
| `waChatSummary`, `waChatMessage`, `waChatsPage`, `waThreadPage`, `waNumber` (health, `needsReconnect`) | yes, api contracts (`e983ae5`); web copy shows as modified in the working tree | Extended by a new `contracts/inbox.ts` (§3); no edit to F3b's shapes |
| F3b `read.ts` (`listChats`, `getThread`, `listNumbersWithHealth`) | **not built** (T12) | Not used (Q3). `listWaNumbers` (exists, F3a, already returns health) feeds the number chips |
| `recordMessageTx` writes `last_*_at` with `GREATEST`, merges origins, `emitChange('message', projectId, conversationId)` | yes (`e5532b0`, local) | Interface; invariant asserted by a test (§11.2) |
| api routes for chats | none (F3b adds none) | 4 routes registered inside `whatsappRoutes` (no `app.ts` edit) |
| `chat.read` (all roles), `chat.note` (staff) in `actionRoles` | yes | No new action |
| `lead.mark` all roles; `markLead`/`changeStatus` (can() + one `lead.status_changed` audit row, outbox rows) | yes (F4b) | Reused unchanged through the existing Server Action `markLead` |
| web `ROUTES.inbox` (all roles, `chat.read`, per project), nav items (staff "Inbox", client "WhatsApp" via `navClient.inbox`) | yes, but `inbox` not in nav `READY` and **no page** | Page + flip `READY` |
| `/api/events`, SWR, `useAutoRefresh` (router.refresh) | `/api/events` no (F14a, D19); SWR no; `useAutoRefresh` yes | New `use-inbox-poll` (no dependency); `/api/events` swap via D6 |
| `RefreshPauseProvider`, `MarkControl`, `ReasonModal`, `StatusChip` (John, `components/leads`) | yes | Imported, not edited |
| `useProjectFormat` (project time zone `time`, `dayLabel`, `date`) | yes; no exported `dayKey` | Local `lib/inbox/thread-days.ts` (no edit to John's `format.ts`) |
| `Tabs`, `SearchField`, `EmptyState`, `Chip`, `Avatar`, `Bidi` (`Phone`, `UserText`), `Skeleton`, `useFocusReturn` | yes | Reused |
| icons for image, mic, video, file, pin, sticker | no (set has `lock`, `search`, `left`, `alert`, `info`, `phone`, `refresh`…) | Local `components/inbox/media-icons.tsx` in the same stroke style (no edit to John's `icons.tsx`) |
| `messages/en/inbox.json`, `'inbox'` in `MESSAGE_MODULES`/`CLIENT_MODULES` | no | New file + one-line edit of John's `request.ts` |
| Dev seed chats | yes: one conversation per lead with chat, **all on number 1, `last_inbound_at`/`last_outbound_at` unset, `onboarded_at` = seed time (so every seeded message is "before onboarding": zero unread)** | New `db/seed/inbox.ts` (§10) + small hooks in John's seed |
| R1 closing test (`tests/http/r1-route-isolation.test.ts`) | fails when a route is added and not touched | Add the four route keys (§11.1) |
| `pg_trgm` | **not in any migration** | Not added (Q5) |

---

## 3. What F3b must provide (interface list) and the fallback if it slips

| # | F3b export or fact | F3b plan § | State on 29 Nov | How F3c uses it | If it slips |
|---|---|---|---|---|---|
| I1 | Tables and the three indexes above; `last_inbound_at`/`last_outbound_at` = max message `ts` per direction, any origin | §3.1, §5.5 step 6, §11 | **merged** (0009, `e5532b0`; on `origin`) | Every query | Nothing to do (0009 and 0010 pushed; §4.1) |
| I2 | Strict shapes `waChatSummary`, `waChatMessage`, `waNumber` (+health, `needsReconnect`) | §2.4 | api merged locally; web copy uncommitted | Base of `inboxChat`; `waNumber` for chips | Build against the api copy; run `scripts/sync-contracts.mjs` after F3b's contract commit lands |
| I3 | `recordMessageTx`: first-writer-wins `ts`/`direction`, `GREATEST` conversation columns, origin merge, project row lock | §5.5 | merged locally | Test data may be written directly; an end-to-end test writes through it | Direct inserts (`tests/helpers/inbox-seed.ts`) need no F3b code |
| I4 | `emitChange(tx,'message',projectId,conversationId)`; for history only when the conversation is new | §5.5 step 8, §11 | merged locally | Feeds D6 later | None needed for polling |
| I5 | `listWaNumbers` returns `health`, `healthReason`, `needsReconnect`, `syncState`, `syncPct` | §2.4, §4.3 | exists (`service.ts` `toWaNumber`) | Chips and banners | none |
| I6 | `listNumbersWithHealth(session, projectId)` | §11 | **not built (T12)** | optional: summary reuses its row mapper if exported | Use `listWaNumbers` rows (identical content) |
| I7 | `listChats`, `getThread` | §11 | **not built (T12)** | **Not called** (Q3) | n/a |
| I8 | History creates contacts/conversations/messages but **no lead** (Q1) | §Q1, §5.5 | design rule, T8 in flight | `lead: null` rendering | Rendering is the same; only the seed differs |
| I9 | Number health transitions and the `health` change row | §6.5, §7.6 | T10 not built | Banners read `wa_numbers.health` | Seed sets health directly |
| I10 | Integration copy keys `integrations.whatsapp.{health.*,healthReason.*,reconnect,sync.declined}` | §4.3 | **not present yet** (T11) | Banner wording | T7 of F3c adds the same key names to `integrations.json` if missing, so T11 merges trivially |
| I11 | "F3b adds no HTTP route; a test asserts the route list is unchanged" | §9.4 | test not written yet | F3c adds routes | Tell F3b: that assertion must allow the four inbox routes (or not be written) |

Assumptions where the F3b plan is silent (each is tested, not trusted): (a) `last_inbound_at` stays equal to the max inbound `ts` after history/echo/live merges in any order (test §11.2 replays shuffled fixtures then compares `last_inbound_at` with `max(ts)`); (b) no cursor encoding is relied on; (c) `wa_conversations.last_message_at` is non-null for any conversation that has a message (the list filters `last_message_at IS NOT NULL`); (d) `contacts.phone_e164` is non-null for WhatsApp contacts (rows without a phone are not listed).

Fixture-first: the api is built and tested on rows inserted directly (`tests/helpers/inbox-seed.ts`), the web on contract-parsed JSON (`web/tests/fixtures/inbox/*`). After T5 of F3b is on the branch, one end-to-end test also feeds F3b webhook fixtures through `app.inject` + `processWebhookRow` and reads them back through the inbox routes (§11.2, skipped with a visible `it.skip` reason until F3b's `webhook.process` handler is on the branch it is run from).

---

## 4. Data model and migration

### 4.1 Migration `0011_f3c_wa_conversation_reads.sql`

**Number and clock.** Next free number was **0010**, but F3b took it (`0010_f3b_wa_pending_names`), so this migration is **0011**; the clock below is the 0009 value and the real check is the named `when` test; latest journal `when` is **1795887750329** (0009). The new entry's `when` must be strictly greater than that and than every earlier entry (Drizzle compares a file's `when` with the latest stored `created_at` and silently skips an older one; 0007 hit this). `drizzle-kit generate` uses `Date.now()`; a named test pins it either way (§11.5). **Push order:** 0009 and the F3b commits exist only on local `master`; 0011 is pushed **only after** 0009 is on `origin/master`, same day, and `git pull --rebase` + `pnpm db:generate` (no-op check) run first. If another migration lands, renumber before pushing; never edit a pushed one.

```sql
CREATE TABLE "wa_conversation_reads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "conversation_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "last_read_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "wa_conversation_reads_conversation_user" UNIQUE ("conversation_id","user_id")
);--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_project_id_projects_id_fk"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_conversation_id_wa_conversations_id_fk"
  FOREIGN KEY ("conversation_id") REFERENCES "wa_conversations"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_user_id_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade;--> statement-breakpoint
-- Hand-appended (drizzle does not generate RLS). A client reads and writes only its own markers; staff pass the standard
-- policy but the service always filters by the caller, so a marker is never returned to anyone else.
SELECT app_secure_tenant_table('wa_conversation_reads', 'write', 'project_id', 'user_id = app_user_id()');
```

The call expands (migration 0002 function) to these policies, FORCE RLS on, grants `SELECT, INSERT, UPDATE, DELETE` to `app_user, app_system`:

```sql
tenant_read   FOR SELECT TO app_user, app_system USING (
  (app_is_staff() OR (current_user = 'app_system' AND project_id = app_project_id()))
  OR (project_id = (SELECT app_client_project()) AND (user_id = app_user_id())));
tenant_insert FOR INSERT ... WITH CHECK (<same expression>);
tenant_update FOR UPDATE ... USING (<same>) WITH CHECK (<same>);
tenant_delete FOR DELETE ... USING (app_is_staff() OR (current_user = 'app_system' AND project_id = app_project_id()));
```

**Indexes: the unique `(conversation_id, user_id)` is the only one.** It serves the list/summary join (`conversation_id` first) and is the `ON CONFLICT` target. No `(user_id, project_id)` index: nothing reads by user alone.

**`client_access` registry:** `wa_conversation_reads` = `write` (own rows). The registry grows from 20 to **21** tables (`tests/helpers/access.ts`, `tests/rls/structure.test.ts` length, `tests/rls/isolation.test.ts` needs one marker row per world in `tests/helpers/db.ts` `seedProject`).

**Backfill safety.** New empty table; no data migration; nothing reads it as required (a missing row = baseline). Seeded/staging data keeps working. The dev seed adds markers separately (§10). No job is started.

Drizzle table (append to `modules/whatsapp/schema.ts`; the `db/schema/index.ts` barrel already exports that file, so it is **not touched**):

```ts
export const waConversationReads = pgTable('wa_conversation_reads', {
  id: pk(), projectId: projectRef(),
  conversationId: uuid('conversation_id').notNull().references(() => waConversations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  lastReadAt: tstz('last_read_at').notNull(),
  updatedAt: updatedAt(),
}, (t) => [unique('wa_conversation_reads_conversation_user').on(t.conversationId, t.userId)]);
```

### 4.2 What a marker means, for staff and for a client user

- One row per `(user, conversation)`: "this person has read everything up to `last_read_at`". Per user, never per team: a manager opening a chat does **not** clear it for another manager or for the client's users, and a client user's read never changes what SHARKX sees.
- A client user's marker is private to that user (RLS filter `user_id = app_user_id()`); staff can technically read all markers through the standard policy, so **no service ever selects another user's marker** and no response carries one (test §11.2). Markers are not exported and are not part of any projection.
- Deleting a user cascades its markers.

### 4.3 Unread rule (exact)

```
baseline(c, viewer) = GREATEST(r.last_read_at, n.onboarded_at)      -- GREATEST ignores NULL: no marker → onboarded_at
unread chat         ⇔ c.last_inbound_at > baseline
unreadCount(c)      = count(m) where m.conversation_id = c.id AND m.direction = 'in' AND m.ts > baseline
```

History messages are older than `onboarded_at`, so they are never unread; live inbound messages after onboarding are, until the viewer reads. The tab filter (column comparison, cheap) and the row count (index range) must agree; a test asserts `unread tab rows ⇔ unreadCount > 0` on shuffled data. **Known limit (R2):** a reconnect restarts `onboarded_at`; live messages that arrived before the reconnect in chats never opened lose their unread state.

### 4.4 Race: a new inbound message versus "mark read"

The client sends `readUpTo` = the `ts` of the newest message **it is showing**. The server stores `GREATEST(existing, LEAST(readUpTo, conversation.last_message_at))` in one upsert. A message that arrives after the viewer's last poll has `ts` greater than `readUpTo` (WhatsApp stamps it later), so it stays unread. `GREATEST` makes the write monotonic (two tabs, retries, out-of-order requests never move it back); `LEAST(…, last_message_at)` stops a forged future value from pre-reading messages that do not exist yet. Documented hole: a message delivered **late with an older `ts`** than the viewer's watermark (Meta retries for days) is not flagged unread; if the thread is open it still appears and is read live.

### 4.5 When "open" marks read (client behaviour)

Mark read fires (debounced 800 ms, one in flight) only when all hold: the thread view is the active view, `document.visibilityState === 'visible'`, the bottom sentinel intersects the scroll box, and the open chat's `unreadCount > 0`. On success the row's `unreadCount` and the summary counts are set to 0 / decremented locally and the next poll confirms. Messages arriving while the viewer is scrolled up do not clear until they scroll to the bottom; the list row keeps its badge.

---

## 5. Contract changes

One `contracts:` commit (T1), additive only, John told first, then `node scripts/sync-contracts.mjs` and both apps typecheck. New file `api/src/contracts/inbox.ts`, `export * from './inbox.ts'` in `index.ts`. **No edit to F3b's shapes**, `common.ts`, `session.ts` (no new action) or `jobs.ts`.

```ts
export const inboxTab = z.enum(['all', 'unread']);
const cursor = z.string().min(1).max(200);            // opaque base64url, validated server side

// F3b's strict summary + what the inbox needs. .extend keeps .strict() (asserted by a test: an extra key must fail).
export const inboxChat = waChatSummary.extend({
  contactPhoneDisplay: z.string(),                    // "+971 50 123 4567", formatted by the api (libphonenumber is api-only)
  unreadCount: z.number().int().min(0),
});
export const inboxNumber = waNumber.extend({ unreadChats: z.number().int().min(0) });
export const inboxSummary = z.object({
  numbers: z.array(inboxNumber),                      // one per connected number, disconnected ones included
  unreadChats: z.number().int().min(0),
  totalChats: z.number().int().min(0),
  servedAt: iso,
});
export const inboxChatsQuery = z.object({
  tab: inboxTab.default('all'),
  numberId: z.uuid().optional(),
  q: z.string().trim().min(2).max(80).optional(),
  cursor: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});
export const inboxChatsPage = z.object({ chats: z.array(inboxChat), nextCursor: z.string().nullable() });
export const inboxMessagesQuery = z.object({
  before: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const inboxThreadPage = z.object({            // newest first; the next page goes upward
  chat: inboxChat,
  messages: z.array(waChatMessage),
  nextCursor: z.string().nullable(),
});
export const markChatReadRequest = z.object({ readUpTo: iso });
export const markChatReadResponse = z.object({ readUpTo: iso });
```

- `inboxChat.lead` stays F3b's `{ id, status } | null` (open lead, D13).
- Nothing staff-only exists in any of these shapes (no owner, stage, notes, wamid, WABA or number provider ids, no marker of anyone). `waNumber` is already client-safe.
- BFF-only shapes (`inboxPollRequest/Response`) live in `web/src/lib/inbox/poll-schema.ts`, not in contracts.
- `knownAuditActions`: **no change** if Q1 = none. If Q1 = one: `wa_chat.read` (entity `wa_conversation`, `meta {}`). T14 adds `lead.note_added` (entity `lead`, `meta { noteId }`) and `contracts/leads.ts` gets `leadNote`, `addNoteRequest`, `leadNotesResponse` (additive; `leadDetail` is **not** changed, so John's projection tests keep passing).
- Docs in T15: CONTRACTS change line, §3 table row, §6 routes.

---

## 6. api module layout (`api/src`)

All new code in `modules/whatsapp/inbox/` (Alex's module). Imports relative with `.ts`. Nothing spreads a database row into a response; every mapper copies fields by name.

| File | Job |
|---|---|
| `contracts/inbox.ts` (+ `index.ts`) | §5 |
| `modules/whatsapp/schema.ts` | + `waConversationReads` |
| `db/migrations/0011_f3c_wa_conversation_reads.sql`, `meta/0011_snapshot.json`, `meta/_journal.json` | §4.1 |
| `modules/whatsapp/inbox/cursor.ts` | `encodeCursor({ t, id })`, `decodeCursor(raw)`: base64url JSON; `t` is the database's **microsecond text** (`to_char(ts at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`), never a JS `Date` (ms truncation would skip or repeat rows that share a millisecond); `t` must match `/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/`, `id` a uuid; bad cursor → `VALIDATION` path `cursor`, code only |
| `modules/whatsapp/inbox/unread.ts` | `baselineSql(userId)` = `GREATEST(r.last_read_at, n.onboarded_at)`; `unreadFilterSql`; the one place the rule of §4.3 lives |
| `modules/whatsapp/inbox/search.ts` | `searchConditions(q)`: `likePattern` escapes `%`, `_`, `\`; name `ILIKE`; phone arm when `q` has ≥ 3 digits (leading `0`/`00` dropped, same rule as Leads); message-text arm (`EXISTS` on `wa_messages`) when `q.length ≥ 3`. Reuses John's `likePattern`/`phoneDigits` if exported from `leads/index.ts` (tell-before-push); otherwise a 10-line copy with a comment pointing at `leads/filters.ts` |
| `modules/whatsapp/inbox/chat-row.ts` | the shared SQL that turns a page of conversation ids into `inboxChat` rows (laterals below) + `toInboxChat(row)` (explicit fields) + `assertChatKeys` (runtime allowlist, like `projection.ts`) |
| `modules/whatsapp/inbox/summary.ts` | `getInboxSummary(session, projectId)`: numbers (via `listWaNumbers` rows), per-number unread chat counts, total unread, total chats, `servedAt`; hit of the poll limiter (§10) |
| `modules/whatsapp/inbox/list.ts` | `listInboxChats(session, projectId, q)` → `inboxChatsPage` |
| `modules/whatsapp/inbox/thread.ts` | `getInboxThread(session, projectId, conversationId, q)` → `inboxThreadPage` |
| `modules/whatsapp/inbox/read-state.ts` | `markChatRead(session, projectId, conversationId, readUpTo)` → upsert of §4.4 |
| `modules/whatsapp/inbox/routes.ts` | `inboxRoutes` plugin (four `defineRoute`s); registered by one line inside `whatsappRoutes` (`routes.ts`), so `app.ts` stays untouched |
| `modules/whatsapp/index.ts` | no new export needed (routes register internally) |
| `lib/rate-limit/index.ts` | + `inboxPoll {60/60 s}`, `inboxPage {120/60 s}`, `inboxSearch {30/60 s}`, `inboxRead {120/60 s}` |
| `db/seed/inbox.ts` + hooks | §10 |
| tests | §11 |

### 6.1 The list query (one statement, page first, then the laterals)

```sql
WITH page AS (
  SELECT c.id, c.number_id, c.contact_id, c.last_message_at, c.last_inbound_at, c.last_outbound_at,
         n.label AS number_label, n.health AS number_health,
         GREATEST(r.last_read_at, n.onboarded_at) AS baseline
  FROM wa_conversations c
  JOIN wa_numbers n ON n.id = c.number_id
  LEFT JOIN wa_conversation_reads r ON r.conversation_id = c.id AND r.user_id = $uid
  [JOIN contacts ct ON ct.id = c.contact_id]                     -- only when q is present
  WHERE c.project_id = $p
    AND c.last_message_at IS NOT NULL
    AND ($numberId IS NULL OR c.number_id = $numberId)
    AND ($unread IS FALSE OR c.last_inbound_at > GREATEST(r.last_read_at, n.onboarded_at))
    AND ($cursor IS NULL OR (c.last_message_at, c.id) < ($t::timestamptz, $id))
    AND (<search or true>)
  ORDER BY c.last_message_at DESC, c.id DESC
  LIMIT $limit + 1
)
SELECT page.*, ct.name, ct.phone_e164, lm.text AS last_text, lm.type AS last_type, ol.id AS lead_id, ol.status AS lead_status, u.n AS unread_count
FROM page
JOIN contacts ct ON ct.id = page.contact_id
LEFT JOIN LATERAL (SELECT text, type FROM wa_messages m WHERE m.conversation_id = page.id ORDER BY m.ts DESC, m.id DESC LIMIT 1) lm ON true
LEFT JOIN LATERAL (SELECT l.id, l.status FROM leads l WHERE l.contact_id = page.contact_id AND l.is_test = false
                   AND l.status <> 'not_qualified' ORDER BY l.created_at DESC, l.id DESC LIMIT 1) ol ON true
LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM wa_messages m WHERE m.conversation_id = page.id
                   AND m.direction = 'in' AND m.ts > page.baseline) u ON true
ORDER BY page.last_message_at DESC, page.id DESC;
```

Rules: runs inside **one** `withTenant(session)` transaction (RLS is the wall, the explicit `project_id` is the scope; wa tables are `read` for clients, the marker table is own-rows). `lastPreview` = `last_text` for `text`, else `null` (media shows its type); `lastType` = `last_type`. `numberHealth` from the number row. `leads` is `write`-access for clients so RLS lets a client read its own client's leads; the `is_test = false` predicate keeps test leads out for everyone (`markLead` would 404 them anyway). The q-less path skips the `contacts` join inside the CTE.

**EXPLAIN-level reasoning at 10 000 conversations (and ~200k to 500k messages) in one project** (to be confirmed by the plan test in §11.5, run through `withTenant` so RLS predicates are in the measured plan):

| Case | Expected plan | Cost |
|---|---|---|
| tab All, any chip, no q | Index Scan Backward on `wa_conversations_project_last_idx` (project_id = $p), Incremental Sort on `id` for equal times, nested loops into `wa_numbers` pk and the reads unique index, **stops at 31 rows**; the three laterals run 31 times on `wa_messages_conversation_ts_idx` / `leads_contact_idx` | single-digit ms |
| tab Unread | same ordered scan with the column predicate; it stops when 31 qualify; worst case (nobody has unread) walks all 10 000 conversations with one marker-index probe each | tens of ms |
| search name or phone | same scan joined to `contacts` by primary key until 31 qualify; worst case 10 000 pk probes | tens of ms |
| search message text (≥ 3 chars) | semi-join `EXISTS` per candidate on `(conversation_id, ts)` then `text ILIKE`; early stop at 31 matches; worst case reads every message of the project once | est. 150 to 400 ms; hard-bounded by `SET LOCAL statement_timeout = '2500ms'` (timeout → `VALIDATION` reason `search_too_broad`, UI: "That search took too long. Try a longer word.") |
| summary (per poll) | one grouped pass over the project's 10 000 conversations joined to numbers and the viewer's markers | ~10 to 20 ms |

Indexes needed: **none new** beyond the unique of §4.1. If the measured ordered scan shows a Sort node over 10 000 rows (tie-break on `id` not absorbed by incremental sort) the fix is an index `(project_id, last_message_at DESC, id DESC)` in the same migration, decided at T4 from the EXPLAIN, not before.

### 6.2 Summary query

```sql
SELECT n.id AS number_id,
       count(c.id) FILTER (WHERE c.last_inbound_at > GREATEST(r.last_read_at, n.onboarded_at))::int AS unread,
       count(c.id)::int AS total
FROM wa_numbers n
LEFT JOIN wa_conversations c ON c.number_id = n.id AND c.last_message_at IS NOT NULL
LEFT JOIN wa_conversation_reads r ON r.conversation_id = c.id AND r.user_id = $uid
WHERE n.project_id = $p
GROUP BY n.id;
```
`numbers` come from `listWaNumbers` rows (ordered `created_at, id`), merged with `unread`; `unreadChats` = sum; `totalChats` = sum of totals.

### 6.3 Thread query

`getInboxThread` first loads the **header** with `WHERE c.id = $conversationId AND c.project_id = $projectId` (same row shape as one list row; missing, or another project's, or another client's → `NOT_FOUND`, same body as an unknown id). Then:

```sql
SELECT m.id, m.direction, m.origin, m.type, m.text, m.ts, to_char(m.ts at time zone 'utc', '…US"Z"') AS ts_us
FROM wa_messages m
WHERE m.conversation_id = $c AND ($before IS NULL OR (m.ts, m.id) < ($t::timestamptz, $id))
ORDER BY m.ts DESC, m.id DESC LIMIT $limit + 1;
```
`nextCursor` from the last returned row's `ts_us` and `id`. Order is purely by `ts`, so history and live messages interleave correctly (F3b merge rules keep first-writer `ts`). `wamid` is never selected.

### 6.4 Mark read

```sql
-- inside withTenant(session): the conversation must be visible and belong to :projectId
INSERT INTO wa_conversation_reads (project_id, conversation_id, user_id, last_read_at)
VALUES ($p, $c, $uid, LEAST($readUpTo, $lastMessageAt))
ON CONFLICT (conversation_id, user_id)
DO UPDATE SET last_read_at = GREATEST(wa_conversation_reads.last_read_at, EXCLUDED.last_read_at), updated_at = now()
RETURNING last_read_at;
```
Hit `inboxRead` first. Response `{ readUpTo: <stored value> }`.

---

## 7. Read API table

All routes: `access: 'session'`, `action: chat.read` on the path `projectId` (every role; a client on a foreign project gets **404 with the same body as an unknown id** from `defineRoute`; a malformed id is 422). Responses are parsed by the strict contract schema (an extra key fails in tests and at runtime).

| Method + url | Query / body | Calls | Projection | `can()` | Audit | Limiter |
|---|---|---|---|---|---|---|
| `GET /projects/:projectId/inbox/summary` | none | `getInboxSummary` (`listWaNumbers` + §6.2) | `inboxSummary` | `chat.read` | none (GET) | `inboxPoll` 60/60 s per user, fail-open on limiter error |
| `GET /projects/:projectId/inbox/chats` | `inboxChatsQuery` | `listInboxChats` (§6.1) | `inboxChatsPage` | `chat.read` | none | `inboxPage` when `cursor`; `inboxSearch` when `q` |
| `GET /projects/:projectId/inbox/chats/:conversationId/messages` | `inboxMessagesQuery` | `getInboxThread` (§6.3) | `inboxThreadPage` | `chat.read` | none | `inboxPage` when `before` |
| `POST /projects/:projectId/inbox/chats/:conversationId/read` | `markChatReadRequest` | `markChatRead` (§6.4) | `markChatReadResponse` | `chat.read` | **`'none'`** (Q1) | `inboxRead` |

`GET` routes carry no mutation; there is **no route that sends a message or changes a chat** other than the marker. A static test asserts `routeSpecs` under `/inbox` are exactly these four.

Web BFF (owner Alex, new; CONTRACTS §6 gets two rows): `POST /api/projects/[projectId]/inbox` (poll: parts `summary | chats | thread`, §9) and `POST /api/projects/[projectId]/inbox/more` (`kind: 'chats' | 'messages'`, one older page). Server Action `markChatRead` (mutation, `defineAction`, `can()` early, api re-checks). The first paint is the Server Component. Marking MQL/SQL/Not qualified uses John's existing Server Action `markLead` (can() `lead.mark` + one audit row).

---

## 8. Page, components and web layout

### 8.1 Route and data flow

`/[locale]/p/[projectId]/inbox?tab=all|unread&n=<numberId>&c=<conversationId>&d=1`

- `tab`, `n`, `c`, `d` are the only URL state (parsed with Zod in `lib/inbox/url.ts`; bad values dropped). **`q` is not in the URL** (D7). `c` present = thread view on small screens; `d=1` = details view; opening a thread **pushes** a history entry (Back returns to the list on mobile), tab/chip changes **replace**.
- `page.tsx` (Server Component): `guardRoute('inbox', projectId)` → `Promise.all` of `getInboxSummary`, `getInboxChats(first page)`, `getInboxThread(c)` when `c` is a uuid (NOT_FOUND → thread `null`, a toast once, `c` dropped) → `<InboxWorkspace>` with props + `servedAt`.
- `InboxWorkspace` (client): store (reducer), polling hook, layout, the `RefreshPauseProvider` from John's leads components (so `ReasonModal` pauses polling), `useFocusReturn`.
- Browser traffic: `POST /api/projects/[id]/inbox` (poll) and `.../more` through same-origin BFF handlers (`assertSameOrigin`, `force-dynamic`, `cache-control: no-store`, Zod on the body, `apiCall`). No `use cache`, no fetch cache, no `unstable_cache`. CSP needs **no change** (same-origin `fetch`; `connect-src 'self'`; no `dangerouslySetInnerHTML`).

### 8.2 File by file (`web/`)

| File | Job |
|---|---|
| `src/app/[locale]/(app)/p/[projectId]/inbox/page.tsx` | server page above (also covered by `structure.test.ts`: calls `guardRoute`) |
| `.../inbox/loading.tsx` | skeleton of the three panes |
| `src/app/api/projects/[projectId]/inbox/route.ts` | poll `POST` |
| `src/app/api/projects/[projectId]/inbox/more/route.ts` | older page `POST` |
| `src/lib/data/inbox.ts` (`server-only`) | `getInboxSummary`, `getInboxChats`, `getInboxThread` (`apiCall` + contract schemas; 404 → `null`) |
| `src/lib/actions/inbox.ts` (`'use server'`) | `markChatRead = defineAction({ input: { projectId, conversationId, readUpTo }, action: chat.read })` |
| `src/lib/inbox/url.ts` (+ test) | parse/build the address state |
| `src/lib/inbox/poll-schema.ts` | BFF request/response Zod |
| `src/lib/inbox/store.ts` (+ test) | reducer: snapshot merge by `servedAt`, list head merge, older pages, optimistic read, sticky open row |
| `src/lib/inbox/signal.ts` (+ test) | `InboxSignal`, `SignalSource`, `pollingSource` (D5, D6) |
| `src/lib/inbox/use-inbox-poll.ts` (+ test) | the hook: one in flight, visibility/focus, backoff, jitter, pause |
| `src/lib/inbox/thread-days.ts` (+ test) | `groupByDay(messages, timeZone)`; key = calendar day in the **project** IANA zone via `Intl.DateTimeFormat('en-CA',{timeZone})` |
| `src/components/inbox/inbox-workspace.tsx` | state, polling, layout (grid), stacked-view logic |
| `inbox-banners.tsx` | number problems and sync progress (callout style of the mockup) |
| `inbox-tabs.tsx` | `Tabs` (underline) Unread (count) / All |
| `number-chips.tsx` | `aria-pressed` toggle pills, one per number incl. disconnected, unread count pill, health dot with sr text |
| `chat-search.tsx` | `SearchField`, 300 ms debounce, ≥ 2 chars |
| `chat-list.tsx`, `chat-row.tsx` | `ul` of buttons, `aria-current`, avatar, name (`UserText`), time, preview ("You: " when last is outbound), unread pill (`99+` cap), health mark; "Load more" button + sentinel |
| `thread-pane.tsx`, `thread-header.tsx` | back button (`left` icon, flips in RTL), avatar, name, `Phone`, number label, status chip, "Details" button below 1100 px |
| `message-list.tsx` | scroll box, top sentinel + explicit "Load earlier messages" button, scroll anchoring, bottom sentinel, `content-visibility:auto` on rows |
| `message-bubble.tsx`, `day-separator.tsx`, `media-placeholder.tsx`, `media-icons.tsx` | §8.4 |
| `readonly-bar.tsx` | lock icon + "Read only. Reply in the WhatsApp Business app." under the thread |
| `details-pane.tsx` | Qualification section: John's `MarkControl` (or the disabled state) + "Open lead" link; nothing else |
| `empty-states.tsx` | no number, no chats, no results, select a chat |
| `new-message-announcer.tsx` | visually hidden `role="status" aria-live="polite"` |
| `messages/en/inbox.json` | all strings (§8.6) |
| `tests/fixtures/inbox/*.json` | hand-built, contract-parsed fixtures (§10) |
| `tests/e2e/stubbed/inbox.spec.ts` | Playwright on the fake api |
| edits in John's files | §14 |

No edit to `src/lib/security.ts` or `proxy.ts` (verified: no Facebook SDK, no new origin).

### 8.3 Layout, breakpoints, stacked views

Tailwind breakpoints already defined: `rail:` 900 px, `wide:` 1100 px. One flush card (radius 16) like the mockup `.inbox`: `grid` columns list 340 px · thread `minmax(0,1fr)` · details 320 px from `wide:`; the grid follows `dir`, so Arabic puts the list **on the right** with no extra CSS. Height `min(72dvh,740px)`, min 480.

| Width | Panes | Rule |
|---|---|---|
| ≥ 1100 | list · thread · details | all three; no `d` |
| 900 to 1099 | list · thread; details is a **stacked view** replacing the thread | "Details" button in the thread header sets `d=1`; the mockup hid details here, which would hide MQL/SQL, so it is not copied |
| < 900 | one pane: list → thread → details | `c` and `d` decide; the back button steps one view; Back button of the browser too |

Only the active view is mounted on small screens; focus moves to the thread heading when a thread opens and returns to the originating row on back (`useFocusReturn`). Table-style horizontal scroll is not needed: rows truncate with ellipsis.

### 8.4 Thread rendering

- **Order:** pages arrive newest-first; the store keeps an ascending array, older pages prepend, live additions append in API order (never re-sorted on the client).
- **Day separators:** `groupByDay` in the **project** time zone; label = John's `dayLabel` (Today / Yesterday / "22 Nov") from `useProjectFormat`, and `date()` ("22 Nov 2026") for days outside the current year. Bubble time = `format.time` (project zone). A message at 21:00 UTC is the next day in Asia/Dubai (test).
- **Bubbles:** incoming at inline-start (paper, 1 px border), outgoing at inline-end (`bg-sx-red-soft`), radius **10 (token `field`) with the tail corner 4 (`sm`)**; the mockup's 14 px is not a brand token, the brand skill wins. Max inline size 76 %. Text inside `<UserText>`, `dir="auto"`, `white-space: pre-wrap`, `overflow-wrap: anywhere`. Outgoing second line: time + "Sent from the WhatsApp Business app".
- **Types:** `text` → text. `image | audio | video | document | sticker | location | other` → placeholder: local SVG icon, label from `inbox.type.*` ("Photo", "Voice message", "Video", "Document", "Sticker", "Location", "Unsupported message"), the caption below when `text` is set (F3b D7), and the muted line "Open it in the WhatsApp Business app." No download, no preview.
- **Delivery status:** none (F3b ignores `statuses[]`), so none is shown.
- **Upward pagination:** the top sentinel (IntersectionObserver) loads the next older page (`more` route, `kind: messages`, cursor from `nextCursor`, 50 per page); the same action is a real **"Load earlier messages"** button for keyboard and screen-reader users; scroll anchoring keeps the same message under the pointer (record `scrollHeight`/`scrollTop` before, restore the difference after). No cap and no virtualization package: rows use `content-visibility: auto` with `contain-intrinsic-size`. At the very first message the button is replaced by "Start of conversation".
- **Stick to bottom:** a new live message scrolls into view only if the viewer was at the bottom; otherwise the position holds (and the unread badge in the list stays).
- **Read-only:** no `form`, `textarea`, text input (other than the search `type="search"`), `contenteditable`, send button or attach button anywhere under `components/inbox/`; the lock bar says why (structure test §11.3).

### 8.5 Details pane and the lead link

Content (mockup `det`, nothing more): heading "Lead details" → section "Qualification" → `MarkControl` for `chat.lead` (`lead.id`, `lead.status`, label = contact name or phone), reasons loaded by John's `leadReasons` action when "Not qualified" is chosen; below it an "Open lead" link to `/p/<id>/leads?lead=<leadId>` (the lead drawer, where assign and notes live for SHARKX; for a client the drawer shows qualification/contact/answers only). **No assignment, owner, stage, notes or timeline anywhere in the inbox, for any role.**

- Open lead present → buttons act on it (can() `lead.mark` for staff and for the client's own users; the api writes the event, the audit row and the pending outbox rows exactly as in Leads).
- `lead: null` → `MarkControl` is not rendered; the text "No open lead yet. A new message from this contact opens one." shows (covers history-only and closed-only chats, D13).
- Several open leads for one contact (should not happen: ingest merges): the newest open one is shown; the Leads screen lists the rest.
- After a mark, `MarkControl` calls `router.refresh()`; the server page re-renders with the new status and `servedAt`, and the store accepts it (D8). Polling pauses while the reason dialog is open (`usePauseRefresh`).

### 8.6 States, a11y, brand

**Screens and states**

| Screen / state | Shows |
|---|---|
| First load | `loading.tsx`: three pane skeletons |
| No number connected (`numbers = []`) | `EmptyState` "No WhatsApp number connected yet" + the view's **one primary red button** "Connect a WhatsApp number" → `/p/<id>/integrations` (all roles may, `integration.manage`) |
| Numbers, no chats yet | list empty: "No chats yet. Chats appear here as messages arrive." and, if any number is `syncing`, the progress banner |
| Tab Unread, nothing unread | "You're all caught up." |
| Search/chip with no match | "No chats match. Clear the search or choose another number." + secondary "Clear" |
| Chat list | rows; open row highlighted (3 px red edge on the inline-start side like `.conv[aria-current]`); unread rows bold with red pill |
| Thread, loading older | button shows busy; focus stays |
| Thread, start reached | "Start of conversation" |
| Thread open on a **disconnected/needs-attention number** | readable; inline banner under the header (reason text + secondary "Reconnect" link to Integrations) |
| Number `syncing` | info banner "Importing chat history for {number}: {pct}%. Chats appear as they arrive." |
| Number `missed` | banner "Reconnect needed for {number}. The history import window passed." |
| Number `declined` | info banner "History not shared for {number}. New messages still appear." |
| `lead: null` | details text (D13), thread unaffected |
| Poll failing | thin non-blocking line "Can't refresh. Retrying…" after 3 failures; data stays; clears on success |
| 429 | same line with the wait; backoff per `retryAfterSec` |
| Search too broad (timeout) | "That search took too long. Try a longer word." |
| Conversation gone/foreign (`c`) | toast, `c` removed, list view |
| Staff vs client | identical panes; client nav label "WhatsApp", staff "Inbox"; client sees only its own client (RLS) |

**Banner wording** reuses `integrations.whatsapp.healthReason.<reason>` and `integrations.whatsapp.health.*` (F3b T11 keys; F3c T10 adds them if absent, same names). Banners list at most 3 numbers then "and {n} more"; one secondary button "Fix connection" like the mockup callout.

**A11y:** tabs via the existing Radix `Tabs` (manual activation); chips are `button aria-pressed`; list = `<ul>` of `<button>`s (each a tab stop; no custom key handling, no keyboard shortcuts); message scroll box `role="region"` with `aria-label` "Conversation with {name}"; **new appended messages are announced by a separate visually hidden `role="status"` region ("{n} new messages")**, not by marking the scroll box live (loading older messages would otherwise announce hundreds of lines); focus order tabs → chips → search → list → thread header → "Load earlier" → messages → details; 3 px red focus ring (`focus-visible:outline-3 outline-sx-red`, as John's components); every icon decorative with the text beside it; unread pill has `aria-label` "{n} unread messages"; `prefers-reduced-motion` respected (no smooth scroll).

**Brand:** light canvas, card radius 16, buttons 12, one primary red button per view (only the no-number empty state has one; banner and Reconnect buttons are secondary black-outline; the reason dialog's Confirm is that dialog's primary), red only for the unread pill, active-row edge and outgoing tint token `sx-red-soft`; no gradients, no dark theme, no emoji; SVG icons (local media icons in the same 24-grid stroke style); naming "SharkX" in body copy; Sharp Sans/GE Flow come from the shell; phone numbers in `<Phone>` (LTR isolate), names in `<UserText>`; logical Tailwind only (`ms-`, `ps-`, `start-`, `text-start`, `self-start/self-end`), enforced by `check-logical-css.mjs`; strings only in `messages/en/inbox.json` (`check-hardcoded-strings.mjs`).

**`messages/en/inbox.json` keys:** `tabs.{unread,all,label}`, `numbers.{all,label,health}`, `search.{label,placeholder,clear,tooShort,broad}`, `list.{empty,emptyUnread,noMatch,loadMore,you,unreadCount}`, `thread.{select,back,details,loadEarlier,start,region,readOnly,sentFromApp,newMessages}`, `type.{image,audio,video,document,sticker,location,other}`, `media.openInApp`, `details.{title,qualification,noLead,openLead}`, `banner.{syncing,missed,declined,more,fix,thread}`, `empty.{noNumber.title,noNumber.body,noNumber.cta,noChats}`, `error.{refresh,retrying,gone}`. English only now; AR/FR at the D18 freeze (AR checked for RTL in T13).

---

## 9. Polling now, events later

```ts
// web/src/lib/inbox/signal.ts
export type InboxSignal = { conversationIds: readonly string[] | 'all'; summary: boolean };
export type SignalSource = (o: {
  projectId: string;
  onSignal: (s: InboxSignal) => void;
  paused: () => boolean;           // a dialog holds the refresh
}) => () => void;                  // returns unsubscribe
export const pollingSource: SignalSource;  // every 5 s while visible → { conversationIds: 'all', summary: true }
// F14a (later): eventsSource — GET /api/events?since=<cursor>; keeps kind in {message, health, lead} for this projectId;
//   message → { conversationIds: [ids], summary: true }; health/lead → { conversationIds: 'all', summary: true };
//   "cursor too old" → 'all'. Components do not change.
```

`InboxWorkspace` does `useInboxSignal(source)`; on a signal it POSTs `/api/projects/[id]/inbox` with `parts: ['summary','chats','thread'?]` (`thread` only when the open chat is in `conversationIds` or `'all'`). Polling always asks for all parts; events will ask for fewer. The BFF handler fans out to the three api routes **in parallel** and returns `{ servedAt, summary?, chats?, thread? , threadGone? }`.

**Cadence:** 5 s while `document.visibilityState === 'visible'`; nothing while hidden; an immediate poll on `visibilitychange` to visible and on window `focus`; single in-flight request (`AbortController`, aborted on param change or unmount); on error back off 5 → 10 → 20 → 40 → 60 s and reset on success; 429 waits `retryAfterSec`; ±10 % jitter so tabs do not align; paused while `RefreshPauseProvider` says so.

**Merge rules (`store.ts`):** each payload carries `servedAt`; an older snapshot never overwrites a newer one (covers a slow poll racing a `router.refresh()`). List: the polled first page is authoritative above its last key; previously loaded older chats are kept only if strictly older than that key and not in the page (dedupe by id; a chat that jumped to the head disappears from the tail). Thread: the polled newest page is merged by id; if it overlaps **nothing** already loaded and messages exist, the thread is reloaded from the newest page (a burst larger than one page) and older pages are dropped. **Sticky open row:** the open chat stays in the Unread list until the tab, chip or search changes, so marking it read does not make its row vanish under the reader.

---

## 10. Security design

- **Client isolation, three walls.** (1) Route guard: client + foreign `projectId` → 404 `{error:{code:'NOT_FOUND'}}`, identical to an unknown uuid, before any read. (2) Services run in `withTenant(session)`: `wa_*` and `leads` are `read`/`write` for clients but RLS confines them to the client's own project; the marker table is confined to the caller's own rows. Every query also has `project_id = $projectId`, and the thread header lookup is `(id, project_id)`. (3) Projection: mappers copy named fields, `assertChatKeys` and the strict response schemas reject anything else; the inbox module **never selects** `leads.owner_id`, `stage_id`, `notes`, `lead_events`, tasks, `wa_message_id`, WABA or provider ids (a static test over the module's source and a runtime `expectClientSafe` over every response body). A client of B asking for A's chat id with B's own `projectId` also gets 404 (the `(id, project_id)` lookup).
- **Notes, assignment, owner never reach a client or an export.** The inbox has none of them in any shape; the notes route (T14) is `chat.note` (staff), 403 for clients, and notes are never in `leadDetail`, list, export, or the inbox.
- **PII.** Logs: the api request logger strips the query string (`lib/http/plugin.ts`); no inbox file logs; `AppError.details` carry only field paths and codes (`cursor`, `search_too_broad`); the search term is never echoed; the BFF reads `q` from a POST body (never in a URL or access log) and does not log bodies; no audit rows carry text; error pages show codes. A static test: no `log.`/`console.` in `modules/whatsapp/inbox/**` and `components/inbox/**`/`lib/inbox/**`.
- **Rate limiting** (Postgres windows, `lib/rate-limit`): the summary route is part of every poll cycle and takes the `inboxPoll` hit (60/min per user; a visible tab uses 12/min, five visible tabs reach the cap); older pages `inboxPage` 120/min; search `inboxSearch` 30/min; mark read `inboxRead` 120/min. Keys are `rateKey('inbox-…', userId)` (hashed). Limiter failure on reads **fails open** (logged by code only); a 429 carries `retryAfterSec`. Because the browser can reach the api only through the BFF routes and the Server Action above, those four limiters cover every path.
- **No caching of tenant data:** `force-dynamic`, `no-store`, `apiCall` already `no-store`; static test greps the new web files for `use cache`, `unstable_cache`, `revalidate`, `next: {`.
- **No sending:** no api or BFF route can send; `components/inbox` has no input except search; `graph.ts` is not imported by anything under `inbox/`.
- **Plain text only** (D10): React escaping, no `dangerouslySetInnerHTML`, no autolink.
- **Limits:** `q` ≤ 80, cursors ≤ 200, `limit` capped, thread messages stay in memory only.
- **Dependency check:** no new package.

---

## 11. Test plan

Fixture-first, so it runs before F3b merges. API tests need the Docker Postgres; `node scripts/verify.mjs` is the gate.

### 11.1 api: routes, isolation, the R1 list

`tests/http/inbox.test.ts` (new) over `app.inject`, on `tests/helpers/inbox-seed.ts` (direct inserts of numbers, contacts, conversations, messages with chosen `ts`, directions, origins, leads, markers):

- **Summary:** per-number unread, total, `totalChats`, health fields, disconnected number present; client of the same project gets the same numbers; counts ignore search.
- **List:** tab All order = `last_message_at desc, id desc`; **equal `last_message_at` ties page stably** (3 pages, no gaps, no repeats); `limit` 30 default / 50 cap / 51 → 422; Unread tab lists exactly chats with unread; chip filters one number; search by name (case-insensitive), by phone with spaces/`+971`/leading `0`, by message text (≥ 3 chars; 2 chars matches name/phone only), `%` `_` `\` literal; a search that matches only an old message finds the chat; `lastPreview` null for media with `lastType` set; `lead` = open lead, `null` for history-only, `null` when only `not_qualified`, test lead ignored; `unreadCount` correct with marker, without marker (history before `onboarded_at` ignored), after a reconnect-like `onboarded_at` bump (documents R2).
- **Invariant:** for shuffled data the Unread tab rows ⇔ `unreadCount > 0`.
- **Thread:** newest first, `nextCursor` null at the start; paging upward over 220 messages with 40 sharing one `ts` is gap-free and repeat-free; cursor carries **microseconds** (rows differing only below a millisecond are not skipped); history and live interleave by `ts`; bad cursor → 422 `VALIDATION` path `cursor`; header `chat` present; foreign conversation, another project's conversation and unknown id → identical 404.
- **Mark read:** writes one marker; second call no-op; **watermark race** (message with later `ts` inserted after the call stays unread); `readUpTo` beyond `last_message_at` is clamped; older value never lowers the marker (monotonic); two users keep independent markers; a client's marker is invisible to staff responses; foreign chat → 404; `audit: 'none'` declared (the test-mode assertion would fail if a row were written).
- **Limiters:** the 61st poll in a minute → 429 with `retryAfterSec`; search 31st → 429; limiter exception does not fail the read.
- **R1 route isolation** (`tests/http/r1-route-isolation.test.ts`): add cases and `touched` keys for  
  `GET /projects/:projectId/inbox/summary`,  
  `GET /projects/:projectId/inbox/chats`,  
  `GET /projects/:projectId/inbox/chats/:conversationId/messages`,  
  `POST /projects/:projectId/inbox/chats/:conversationId/read`  
  (client of A: 200 on A, 404 identical to unknown on B, B's conversation id with A's project id → 404, bodies contain none of B's ids, conversation ids or phones). T14 adds `GET /leads/:id/notes` and `POST /leads/:id/notes` (client → 403). The closing test fails otherwise.
- `tests/http/client-isolation.test.ts` (seeded data): Lina (client of Lumière) reads Lumière's chats only; a Pearl conversation id → 404; `expectClientSafe` on every inbox body for client **and** staff.
- `route-actions.test.ts` / `guard.test.ts` pick the routes up (each declares an action and audit).

### 11.2 api: unit and data invariants

`cursor.test.ts` (round trip, microsecond text, rejects bad `t`/`id`); `search.test.ts` (escape, phone digits, 2-char rule); `unread.test.ts` (baseline matrix: no marker, marker before/after `onboarded_at`, null `last_inbound_at`); `projection` test (explicit keys; adding a key to a row never reaches a body); contract tests (`inboxChat` stays strict; extending `waChatSummary` is strict).  
**F3b interface checks:** shuffled replay of F3b fixtures (history + live + echoes) through `app.inject` + `processWebhookRow` (when T6 is on the branch), then `last_inbound_at = max(ts) of in` and the thread reads equal the stored messages (assumption (a) of §3); a history-only conversation reads `lead: null`; a disconnected number's chats stay readable.

### 11.3 api structure and web structure

`tests/security/inbox-boundaries.test.ts` (new dir; F3b plans `wa-boundaries.test.ts` beside it): inbox files import no `openToken`, `integrationTokens`, `graph.ts`, `notes`, `leadEvents`; select none of `ownerId|owner_id|stageId|stage_id|waMessageId|wa_message_id|wabaId|waba_id|phoneNumberId|phone_number_id`; contain no `log.`/`console.`; `routeSpecs` with prefix `/projects/:projectId/inbox` are exactly the four routes and none is a send.  
Web `src/components/inbox/structure.test.ts`: no `<form`, `<textarea`, `contentEditable`, `type="text"`, `<button type="submit"`; no physical-direction classes; no `use cache|unstable_cache|dangerouslySetInnerHTML`; no hard-coded strings (script).

### 11.4 web component and unit tests (fixtures in `web/tests/fixtures/inbox`, parsed by the contract so drift fails)

- Tabs: Unread count shown, All has none; counts follow the selected chip; tab switch updates the address (`replace`).
- Number chips: one per number incl. disconnected (health mark + sr text); selecting filters; unread count per chip.
- Search: debounced 300 ms, ≥ 2 chars, clear button, `q` **not** in the URL, request body carries it.
- List: unread pill (`99+`), "You:" prefix, media preview shows type label, `UserText`/`Phone` isolates, sticky open row on the Unread tab.
- Thread: **upward pagination** (button and sentinel mock) preserves anchor, stops at start, merges without duplicates; day separators in the project zone (Dubai midnight crossing, year boundary label); bubble sides by direction; placeholders per type with caption; no send box (structure test above).
- Banners: disconnected, needs attention, `missed`, `declined`, `syncing` with pct; thread banner for a chat on a bad number; "No open lead" with no `MarkControl`; `MarkControl` shown with the lead's status.
- Store: older snapshot never wins, head merge, burst reload, optimistic read, sticky row.
- Poll hook: 5 s interval (fake timers), none while hidden, immediate on visible/focus, single in flight, backoff and jitter bounds, 429 wait, paused by dialog.
- Mark read hook: fires only with visible + bottom sentinel + `unreadCount > 0`, debounced, sends the newest displayed `ts`, not `now`.
- **RTL order:** under `dir="rtl"` the DOM order is list → thread → details and no physical-direction class exists (visual check in T13 screenshots).
- **Permission tests (web):** client role renders no staff-only element and the details pane has no owner/assign/notes; the nav shows "WhatsApp" for a client.
- `structure.test.ts` (nav): `inbox` page calls `guardRoute('inbox', …)`; `READY` includes `inbox`.
- Playwright `stubbed/inbox.spec.ts` (fake api): staff and client flows (list, tab, chip, search, open thread, load earlier, mark MQL, reason dialog, banners, mobile list→thread→details at 360 px, AR screenshot).

### 11.5 RLS, migration, plan tests

- `tests/rls/wa-conversation-reads.test.ts`: client A reads/writes only its own marker; client A cannot read B's markers or another user's marker in A; client A cannot insert for another user or project; staff pass; `app_system` of A sees A only; delete is staff/system only; `structure.test.ts` registry = 21 tables with `wa_conversation_reads: write` and the four tenant policies.
- `tests/db/migration-0011.test.ts`: (a) journal entry `0011` has `when` **> 1795887750329 and > every earlier entry** (named assertion; the existing strict-increase test also runs); (b) `meta/0011_snapshot.json` exists (existing test); (c) a scratch database migrated to 0009 with the real journal truncated then `runMigrations` applies 0011 (table, unique, FKs, policies, registry row); (d) `db:generate` on the final schema is a no-op.
- `tests/db/inbox-plan.test.ts` (slow, `testTimeout 60 s`): generate 10 000 conversations / 10 000 contacts / 20 messages each with `INSERT … SELECT generate_series` as the owner, `ANALYZE`, then through `withTenant` (RLS in the plan): `EXPLAIN (FORMAT JSON)` of the list page asserts an Index Scan on `wa_conversations_project_last_idx`, no Seq Scan on `wa_messages`/`wa_conversations` for tab All, and timing budgets (All 100 ms, Unread 250 ms, name search 250 ms, text search 1500 ms; `INBOX_PERF_RELAX=1` doubles them on slow CI). The measured numbers are written to the test log; **text search over 400 ms triggers Q5**.

### 11.6 Acceptance mapping (tracker ids)

| Tracker | Spec criterion | Proven by |
|---|---|---|
| **F3.6** Inbox UI | Read-only; tabs Unread/All | §11.1 list/summary, §11.4 tabs, structure test (no send box) |
| F3.6 | Number chips | §11.1 chip filter + summary, §11.4 chips |
| F3.6 | Search | §11.1 search cases, §11.2, §11.4 search, §11.5 plan test |
| F3.6 | Thread, long threads paginate upward, day separators in project zone | §11.1 thread paging, §11.4 pagination + separators |
| F3.6 | MQL/SQL/Not qualified buttons (can() + one audit row) | §11.4 details pane + John's existing `status.test.ts`; e2e stubbed mark flow; T12 manual on seed (real service) |
| F3.6 | Media as typed placeholder | §11.4 placeholders |
| F3.6 | Disconnected number readable with banner | §11.1 + §11.2 + §11.4 banners |
| F3.6 | Unread per viewer | §11.1 mark-read, race, independence; §11.2 baseline |
| F3.6 | Mobile stacked views, RTL | §11.4 RTL, e2e 360 px/AR screenshots |
| F3.6 | Permission: other client gets nothing; client never gets notes/owners | §11.1 R1 + client-isolation, §11.3 boundaries, §11.4 permission |
| **F3.7** Assign and notes | "Assign and notes in the lead drawer, SHARKX only; the inbox shows neither" | §11.3/§11.4 (inbox has neither), existing `assign.test.ts` (F4b), T14 notes tests (staff 200, client 403, never in `leadDetail`/export/inbox) |

---

## 12. Flows end to end

1. **Open the inbox.** Nav item → `/p/<id>/inbox` → `guardRoute('inbox')` → server loads summary + first 30 chats (+ thread if `c`) → client store seeded, poll starts after 5 s. No number → empty state with the one primary button.
2. **Switch tab.** Unread/All → `router.replace` with `tab` → page re-renders server side (first page for the new tab; chip/search state kept in the client) → store snapshot replaced (newest `servedAt`).
3. **Filter by number.** Chip → `n=<id>` → same path; the Unread tab count shows that number's unread; chips keep their own counts.
4. **Search.** Typing → 300 ms → POST `…/inbox` with `q` (≥ 2 chars) → chats page 1 replaced; counts unchanged; polls keep carrying `q` until cleared; "too broad" timeout shows the message.
5. **Open a thread and mark read.** Row click → `push ?c=<id>`; thread page (50 newest) fetched by the poll route; bottom sentinel visible + tab visible + `unreadCount > 0` → 800 ms → `markChatRead({ readUpTo: newest ts })` → api upsert → row count 0, summary decremented, next poll confirms. A message arriving later keeps its badge.
6. **Page upward.** Top sentinel or "Load earlier messages" → POST `…/inbox/more` `kind: messages` with the cursor → older page prepended with scroll anchoring; repeat until `nextCursor` null → "Start of conversation".
7. **Qualify from the thread.** Details pane → `MarkControl` → MQL/SQL calls `markLead` (can() `lead.mark`, one `lead.status_changed` audit row, outbox rows) → toast, `router.refresh()` → new `lead.status` flows into the row/header; Not qualified → reason dialog (polling paused) → confirm. No open lead → disabled text. Client users can do the same for their own client's lead.
8. **New message arrives.** Webhook → F3b stores it and `emitChange('message')` → next poll (≤ 5 s): list reorders, unread pill appears (or the open thread appends and the announcer says "1 new message"; if the viewer is at the bottom it scrolls and marks read). With F14a: the `message` change triggers the same fetch immediately (D6).
9. **Disconnected number.** Summary shows the number with health ≠ connected → banner + chip mark; its chats list and read normally; thread banner explains and links to Integrations ("Reconnect"); the sync banner shows progress while a history import runs.

---

## 13. Manual checklist

Before the first real connect (fixtures only): 360 px layout of all three views (no page scroll, no clipped buttons); RTL (Arabic: list on the right, back arrow flipped, bubbles mirrored, phone numbers LTR, mixed Arabic/English bubble text); long-thread scroll (220 messages, anchor holds when loading older pages, no jump on live append while scrolled up); polling while the tab is hidden (network panel shows no requests; one immediate request on return); two tabs, same user, read in one clears the other within 5 s; two users keep separate unread; 429 line after 60 polls/min; screen reader: tabs, list, thread region, "new messages" announcement; keyboard only: reach every control, 3 px red ring visible; client login (Lina) sees only Lumière and no staff element; staff and client use the same seeded chat and the staff drawer shows assign/notes while the inbox does not.

**After the first real WhatsApp connect (not before):** open a real chat and check: history chats appear after the sync with no unread, a live message sets unread, mark read clears it, numbers/chips and the sync banner match `wa_numbers`, a chat on a number you disconnect shows the banner and stays readable, a real media message shows the typed placeholder, a real Arabic chat renders RTL, search by a real name/phone/word; read the measured text-search time on real volume. Record anything that differs from the fixtures here and in F3b's ledger.

---

## 14. Cross-owner list (tell before push)

| Who | What | When |
|---|---|---|
| **John** | `contracts:` commit adds `contracts/inbox.ts` (+ `leads.ts` additions in T14) | before T1 push |
| **John** | `web/src/lib/nav/config.ts`: `'inbox'` into `READY` (own commit); nav tests updated | before T10 push |
| **John** | `web/src/lib/i18n/request.ts`: `'inbox'` in `MESSAGE_MODULES` and `CLIENT_MODULES` (own commit) | before T10 push |
| **John** | `api/src/db/seed.ts` / `seed/*`: hook calling `seedInbox`, and for seeded numbers `onboardedAt` ≈ 45 days back plus `lastInboundAt`/`lastOutboundAt` set on seeded conversations (without it every seeded message is "before onboarding": zero unread) | before T8 push |
| **John** | `api/src/modules/leads/index.ts`: export `likePattern`, `phoneDigits` (one line; otherwise a copy) | before T4 push |
| **John** | Imports (no edits): `components/leads/{mark-control,reason-modal,refresh-pause,leads-table(StatusChip)}`, `lib/actions/leads.ts (markLead, leadReasons)` | informational |
| **John** | `web/tests/e2e/support/{fake-api,fixtures}.ts`: inbox routes and fixtures | before T13 push |
| **John** | `web/src/components/leads/lead-drawer.tsx`: optional "Open chat" link (staff; F4b plan said it arrives with F3c), and the notes section in T14 | before T14 push; cut first |
| Alex (own) | `modules/whatsapp/*`, `lib/rate-limit/index.ts`, `contracts/inbox.ts`, `0011`, `web/src/components/inbox/*`, `lib/inbox/*`, BFF routes, `messages/en/inbox.json`, docs | — |
| F3b (same owner, parallel work) | T12 shrink (Q3); the "route list unchanged" assertion must allow the four inbox routes; 0009 pushed before 0011; I10 key names | before T2 push |
| F14a (later) | `eventsSource` per §9; `/api/events` kinds `message`/`health`/`lead` | spec note in T15 |

---

## 15. Build order (small commits on `master`, prefix `F3c:`; `git pull --rebase`, then `node scripts/verify.mjs` before every push)

| Step | Commit | Acceptance to tick |
|---|---|---|
| T0 | Pre-flight (no F3c code): confirm F3b state (0009 on `origin`? else hold pushes of 0011), `git pull --rebase`, `pnpm db:generate` is a no-op, answers to Q1 to Q6; `node scripts/track.js F3.6 --status now --pct 0 --note "inbox api started"` | — |
| T1 | `contracts: inbox shapes (chat unread, summary, pages, mark read)` + `node scripts/sync-contracts.mjs` (John told) | both apps typecheck; strictness test |
| T2 | `F3c: wa_conversation_reads table, RLS, rate rules` (schema, migration 0011, snapshot, journal `when`, registry 21, isolation seed row, RLS + migration tests) | §11.5 RLS and migration tests |
| T3 | `F3c: inbox test data and 10k plan test helpers` (`tests/helpers/inbox-seed.ts`, perf generator, `inbox-plan.test.ts` skeleton) | fixtures build; plan test measured, Q5 decided from numbers |
| T4 | `F3c: inbox summary and chat list` (`unread.ts`, `search.ts`, `cursor.ts`, `chat-row.ts`, `summary.ts`, `list.ts` + unit and integration tests) | list/summary/search/unread cases; plan budgets |
| T5 | `F3c: inbox thread` (`thread.ts` + tests) | upward paging, µs cursor, 404s |
| T6 | `F3c: mark chat read` (`read-state.ts` + tests; Q1 applied) | race, monotonic, independence |
| T7 | `F3c: inbox routes and isolation tests` (`routes.ts`, registration in `whatsappRoutes`, R1 list, client-isolation, boundaries test) → `track.js F3.6 --pct 40 --note "inbox api done on fixtures"` | §11.1, §11.3 |
| T8 | `F3c: inbox demo seed` (`seed/inbox.ts` + hooks, John told) | seed test: synthetic, unread rows, long/Arabic/media threads, disconnected number |
| T9 | `F3c: inbox data layer, BFF poll routes, store and poll hook` (no UI) | store, hook, signal tests; BFF same-origin + body validation tests |
| T10 | `F3c: inbox page, list pane, tabs, chips, search` (page, `loading`, nav `READY`, i18n modules, `inbox.json`, banners, empty states; brand skill read first) | tabs/chips/search/list tests, structure test |
| T11 | `F3c: thread pane` (bubbles, separators, placeholders, upward pagination, read-only bar, mark-read hook, announcer) | §11.4 thread tests |
| T12 | `F3c: details pane and stacked views` (`MarkControl` reuse, lead link, three-view navigation, a11y pass) → `track.js F3.6 --pct 85` | details/permission/RTL tests |
| T13 | `F3c: inbox e2e and screenshots` (fake api, `stubbed/inbox.spec.ts`; 1440/900/360, EN/AR) → `track.js F3.6 --status done --pct 100 --note "dev done; real chats unchecked"` | e2e green |
| T14 | **optional, needs Q2:** `F3c: internal notes in the lead drawer` (`leads/notes.ts`, `GET/POST /leads/:id/notes`, `lead.note_added`, drawer section, "Open chat" link; John told) → `track.js F3.7 --status done --pct 100` (without T14: `--pct 60 --note "assign done; notes writer pending"`) | notes tests; client 403; never in `leadDetail`/export |
| T15 | `docs: F3c contracts, routes, spec header` (CONTRACTS change line, §3 table, §6 api and BFF routes; ARCHITECTURE §4 `client_access` list; F3c spec "Files touched" and "Reads …" lines; F14a note for `eventsSource`) | docs consistent |
| T16 | Manual run of §13 after the first real connect; record differences | F3.6/F3.7 notes updated |

**Estimated size: 17 steps (T0 to T16): 13 code commits plus pre-flight, docs and the manual run.** About 2 working days at Claude Code speed for T1 to T13 (D12 to D13), 2.5 to 3 with T14. Cut first if late: the "Open chat" link, AR screenshots (moved to the F2c pass), the thread-level banner copy variants.

---

## 16. Risks and open questions

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| R1 | F3b shapes and ingest are fixture-only | Real chats may differ (empty text, odd types, no phone) | Tolerant rendering (`other` placeholder, missing name → phone); skip rows without a phone; T16 on real data |
| R2 | Unread baseline uses `onboarded_at`; a reconnect restarts it; late older-`ts` deliveries are not flagged | Some live messages read as already read | Documented (§4.3, §4.4); the alternative is a F3b column (Q4) |
| R3 | `last_inbound_at` invariant owned by F3b | Tab filter and row count could disagree | Invariant test on shuffled replay; the list count query does not trust the column for the number, only for the tab |
| R4 | Message-text `ILIKE` cost | Slow search on very large projects | Bounded, measured at T3; `pg_trgm` question only if > 400 ms (Q5) |
| R5 | `MarkControl` calls `router.refresh()`; the client store holds state | Stale props could overwrite polls | `servedAt` newest-wins (D8) + test |
| R6 | Very long threads (thousands of DOM rows) | Memory, scroll cost | `content-visibility: auto`; no cap; revisit if measured |
| R7 | Marker upsert per chat open | Write volume | Only when `unreadCount > 0`; debounced; `inboxRead` limiter; no audit row (Q1) |
| R8 | 5 s polling × viewers | 3 queries + one limiter write per cycle per viewer | Measured cost is tens of ms at 10k; F14a events cut it; hidden tabs idle |
| R9 | `audit: 'none'` departs from CLAUDE.md's wording | Reviewer objection | Q1; one-line switch to `one` |
| R10 | Seed hooks in John's files | Merge friction | Tell first; own commit; new logic in a new file |
| R11 | F3b T12 duplicates the list/thread | Two queries drift | Q3; F3c owns them, F3b T12 reduced |
| R12 | 0011 depends on 0009 and 0010 (F3b), now both on `origin` | Migration order break | Closed on 29 Nov: both are on `origin/master`; the `when` test stays |
| R13 | Search term visible in the client's own memory/DevTools | None beyond the user's own session | Not in URLs or logs (D7) |
| R14 | Mobile Safari `dvh` and IntersectionObserver edge cases | Mark-read or load-earlier misfires | Manual 360 px checklist; button fallback for load-earlier |
| R15 | Notes scope (Q2) | F3.7 cannot be ticked | T14 optional block; tracker note says so |

Still open (non-blocking): AR/FR strings at the D18 batch; whether a rail unread badge is wanted (Extra, not planned); an agency-wide "all clients" inbox (the mockup is per client; Extra).

---

## 17. Sources

- Repo files read: `CLAUDE.md`; `docs/specs/{F3c-inbox-ui,F3b-technical-plan,F3b-whatsapp-sync,F3a-technical-plan,F4b-leads-ui,F4b-technical-plan,CONTRACTS,ORDER,F14a-health-events,STATUS}.md`; `docs/PRD.md` F3/F4; `docs/ARCHITECTURE.md` §4, §5, §7, §8; `skills/sharkx-brand-guidelines/SKILL.md`, `assets/tokens.json`; `docs/inputs/sharkx-crm-mockup.html` (`viewInbox`, `.inbox`, `.conv`, `.msg`, responsive rules; git-ignored).
- api: `modules/whatsapp/{schema,service,routes,index}.ts`, `modules/leads/{status,qualification,access,projection,routes,schema,filters,detail}.ts`, `modules/contacts/*`, `modules/notifications/*`, `lib/{tenant,http/route.ts,http/plugin.ts,errors,rate-limit}`, `contracts/{common,session,whatsapp,http}.ts`, `db/migrations/{0002,0009}` and `meta/_journal.json` (latest `when` 1795887750329), `db/seed.ts`, `db/seed/data.ts`, `tests/{helpers,http,rls,db}`.
- web: `app/[locale]/(app)/p/[projectId]/{layout,leads/page}.tsx`, `components/{leads/*,ui/*,shell/*}`, `lib/{nav/*,use-auto-refresh.ts,api/client.ts,action.ts,i18n/*,security.ts,actions/leads.ts,data/leads.ts}`, `app/api/notifications/route.ts`, `messages/en/shell.json`, `globals.css` (breakpoints `rail` 900, `wide` 1100; radius tokens).
- Git state on 29 Nov 2026: local `master` `f1ff912`, 14 commits ahead of `origin/master` `61a89bc`; `origin` has no `0009`.
