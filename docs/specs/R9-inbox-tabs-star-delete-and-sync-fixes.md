# R9 · Inbox tabs, starred chats, delete a chat, clients home lead counts, WhatsApp sync and message fixes
Owner: as built (commits 2026-12-19, prefix `R9:`; `7b64bd9` touches Alex's `whatsapp/sync.ts`) · full stack (web + api + db + tests) · Release: none (an **Extra**) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD (extends [F3](../PRD.md#f3) and F2b)

> **Written 2026-12-23, after the build.** R9 shipped without a spec. This file records what is on `master` so later specs (R10, R15, the mobile app M0) can point at it. It is a description of shipped behaviour, not a plan; nothing here is still to do except where "Open" says so.

## Goal
Staff and client users find the chats that matter faster (tabs, stars), staff can remove a chat, the clients home shows lead counts over three ranges, and a refused WhatsApp history sync no longer loops.

## Sub-features
| # | Sub-feature | Commits |
|---|---|---|
| S1 | Clients home: leads for the last 7 days, last 28 days and all time | `a113c8d`, `a29a015` |
| S2 | Inbox tabs Unread, All, Recent, Starred; star a chat (per user); delete a chat (staff) | `b09e5b1` (contracts), `d4b19ab` (api), `7e2f977` (web) |
| S3 | Inbox import progress bar and skeletons | `7e2f977`, `acc0d97` |
| S4 | Message kinds: readable text for system notices and orders, unsupported kinds named and counted, events Meta wraps as unsupported are ignored | `6f65398`, `32b97f1`, `acc3036` |
| S5 | History sync: a Meta refusal is not retried in the job; the watchdog asks less often as the number ages; only early refusals are e-mailed | `7b64bd9` (email part later removed by [R10](R10-whatsapp-sync-refusal-needs-attention.md)) |

## Shared by all sub-features
- Table: `wa_conversation_stars` (migration `0022_r9_wa_conversation_stars.sql`): `project_id`, `conversation_id`, `user_id`, unique per chat and user, cascades with the chat, the project and the user. RLS: `write`, rows limited to `user_id = app_user_id()` (a person sees and changes only their own stars).
- Routes (api, under `/projects/:projectId/inbox`): `GET summary`, `GET chats?tab=`, `GET chats/:conversationId/messages`, `POST chats/:conversationId/read`, `POST chats/:conversationId/star`, `DELETE chats/:conversationId`.
- Permissions: `chat.read` for list, thread, read marker and star (staff, and client users on their own project); `contact.delete` for deleting a chat (staff only).
- Audit: `wa_chat.deleted` (ids and counts only, never text). Starring is a personal view setting, not audited (like the read marker).
- Contracts: `inboxTab` = `unread | all | recent | starred`; `starred` flag on a chat row; `setChatStarRequest` / `setChatStarResponse`; delete-chat response with counts.

## S1 · Clients home lead counts
**Person story:** As staff, I see on the clients home how many leads each client project had in the last 7 days, the last 28 days and in total.
**Rules:** `leads7d`, `leads28d` and the all-time count are computed in the same home query, time-zone aware like "today", test leads excluded. The columns replace the earlier single count.

## S2 · Tabs, star, delete a chat
**Person story:** As a staff member or a client user, I filter the inbox to unread, recent or starred chats and star the ones I follow; as staff, I can delete one chat.
**Rules:**
- **Unread:** chats with messages after this user's read marker. **All:** every chat. **Recent:** a message in the last 7 days. **Starred:** chats this user starred. Default tab: All.
- **Star** is per user: another user's stars never show, and a client user can star in their own project.
- **Delete a chat** removes its messages, stored media, read markers and stars (foreign keys). The contact and their leads stay: a person can have leads from other sources, and removing a person is "delete contact" ([R5](R5-client-website-and-delete.md)). A new message from the same customer starts the chat again. One audit row; a change event refreshes open screens.
**Errors:** unknown chat or another project's chat → 404 (same body as an unknown id); a client user deleting → 403.
**Tests:** `api/tests/http/inbox-star-delete.test.ts`, route isolation (`r1-route-isolation.test.ts`), RLS isolation and structure.

## S3 · Import progress
The inbox shows a progress bar with skeleton rows while a number's history imports, and hides both at 100% without waiting for the sync state to flip. The open chat shows a loading skeleton.

## S4 · Message kinds
- System notices and orders show Meta's readable text instead of a bare label.
- For a message Meta sends as `unsupported`, the sub-kind Meta names (poll, gif, link preview …) is kept and counted by name only; the label in the thread is friendlier.
- Reactions, edits, revokes, poll votes, pins and "keep in chat" are events, not messages: they are counted and not stored, even when Meta wraps them as `unsupported`.

## S5 · History-sync retries
- A Meta refusal of the history request is not retried inside the job.
- The watchdog asks again with growing gaps as the number ages (`retryGapMs`: 10 min, 1 h, 6 h).
- R9 e-mailed only refusals in the first 20 minutes after connecting. **Superseded by R10:** no email at all; the number shows Needs attention instead.

## Dependencies
F3a–F3c (WhatsApp inbox), R7 (photos: counted in the delete), F2b (clients home).

## Out of scope
Bulk delete, archive, labels or folders, starring shared across a team, deleting a single message, restoring a deleted chat. Mobile: tabs and star are in the mobile inbox ([M0](M0-mobile-app.md)); delete a chat stays on web.
