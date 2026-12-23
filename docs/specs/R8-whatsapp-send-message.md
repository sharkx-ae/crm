# R8 · Send WhatsApp messages from the CRM

Owner: A (Alex) · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

**APPROVED 2026-12-21 by the owner (S1 first).** Sending was out of scope in the SOW 2026-10-16; the owner has asked for it, and PRD F3 and the `CLAUDE.md` "Never" line were changed in the same `docs:` commit. Written change order to be filed with the SOW. S2 and S3 still need their own go-ahead.

Build notes (S1): Meta error codes ride in `AppError('CONFLICT', { details: { reason } })` instead of new top-level error codes; audit actions are `whatsapp.message_sent` and `whatsapp.message_failed` (the audit regex has no second dot).

## Goal

Staff can reply to a customer from the inbox on the same WhatsApp number the customer wrote to, and see whether it was delivered and read.

## Today

- Inbox thread is read-only, no send box (PRD F3). Client users are read-only too.
- Messages sent from the phone's WhatsApp Business app arrive as `smb_message_echoes` (origin `app`, direction `out`) and are stored once by wamid (`record-message.ts`).
- `statuses[]` in the `messages` webhook (sent, delivered, read, failed) is counted and ignored (`payload.ts`).
- Graph helpers exist (`graph.ts`: `call`, `withToken`, `bearer`, `appSecretProof`, timeout and size caps). The token is stored AES-256-GCM per WABA. `whatsapp_business_messaging` is approved.
- Stored message types and origins are fixed enums (`msgType`, `origin` in contracts).

## Meta rules this spec must respect

| Rule | Effect |
|---|---|
| Customer service window: free-form messages only within 24 h of the customer's last message | The send box is on only inside the window. Outside it, templates only. |
| Template messages are created and approved in Meta, not here | The CRM lists approved templates and sends them. It never creates or edits one. |
| Meta bills per message or conversation and needs a payment method on the WABA | Not a CRM cost line. Shown to staff as a note in Settings. |
| Quality rating and messaging limits per number | A `failed` status with a quality or limit code is surfaced, and one alert email per number (rate-limited). |
| A number that is `not_connected` or `broken` cannot send | The send box is off with the reason. |

## Locked decisions (proposed)

| # | Decision |
|---|---|
| D1 | Staff (`super_admin`, `manager`) and the client's own users send, each only on their own scope (a client only on their own project). New action `whatsapp.send`, audited (actor kind `client` for a client user). Changed 2026-12-21 at the owner's request. |
| D2 | One message goes from the number of the open conversation. No bulk send, no broadcast, no scheduled send, no sending to a number that has not messaged us first. |
| D3 | Text first (S1). Templates (S2) and photo send (S3, needs R7) follow as separate, optional steps. |
| D4 | The send is queued: the route stores a `pending` outbound row and returns; a worker job calls Graph. The browser never sees the token. |
| D5 | The wamid Meta returns is stored on the row. The later `smb_message_echoes` echo and the status webhooks merge into the same row by wamid, so a message is never shown twice. |
| D6 | No auto-replies, no automation that sends. A rule may not trigger a send. |
| D7 | Message bodies are never logged or put in alerts or audit `meta`. Audit holds ids and the type only. |
| D8 | Spectrum primary on the thread view is the **Send** button; the MQL/SQL/Not qualified buttons stay secondary there. |

## Sub-features

| # | Sub-feature | Est. |
|---|---|---|
| S1 | Reply with text, delivery ticks | 4 d |
| S2 | Templates outside the 24 h window | 2–3 d |
| S3 | Send a photo (replaced by [R15](R15-whatsapp-media-and-documents.md) S2: not built here) | 1–2 d |

## Shared by all sub-features

- Tables: `wa_messages` (add `status`, `status_at`, `error_code`, `sent_by`), `wa_conversations` (add `last_inbound_at` for the window), new `wa_templates_cache` (S2).
- Routes (api): `POST /projects/:projectId/whatsapp/conversations/:id/messages`, `GET /projects/:projectId/whatsapp/templates` (S2).
- Worker: `wa.message.send` (retry, idempotent on the row id).
- Permissions: `whatsapp.send` (staff). Audit: `whatsapp.message.sent`, `whatsapp.message.failed`.
- Contracts commit first (new action, audit actions, message status enum, send request and response); tell John, then `node scripts/sync-contracts.mjs`.
- Files: `api/src/modules/whatsapp/{send,status,templates}.ts`, `api/src/worker/jobs/wa-send.ts`, inbox thread composer in `web/src/components/inbox/`, `web/messages/en/{inbox,legal}.json`.

## S1 · Reply with text

**Person story:** As staff, I type a reply in the thread so the customer gets it on WhatsApp from the same number.
**Screens (web):** a composer under the thread: multiline field, Send. States: disabled with a reason when the window is closed ("Over 24 hours since their last message. Use a template." once S2 exists, otherwise a plain note), the number is not connected, or the role is client (no composer at all). Sent rows show: clock (pending), one tick (sent), two ticks (delivered), two ticks in the accent colour (read), a warning icon and a short translated reason (failed) with **Retry** for failed rows that are retryable. Max 4096 characters, counter near the limit. RTL: logical classes, the text field follows the message language.
**Route → worker:** `POST …/conversations/:id/messages { text, clientRequestId }`. Checks `can('whatsapp.send')`, window open, number attached. Inserts a `pending` outbound row (origin `crm`, new origin value) in one transaction and queues `wa.message.send`. `clientRequestId` makes a double click a no-op. The job calls Graph `POST /{phone_number_id}/messages`, stores the wamid, sets `sent`; on a retryable Graph error it retries with backoff; on a permanent one it sets `failed` with the code.
**Status webhooks:** `statuses[]` updates `status` forward only (sent, delivered, read) and never backwards; `failed` records the code. Out-of-order and duplicate statuses are safe.
**Echo merge:** if the echo arrives before the job stored the wamid, it waits on the same conversation lock and merges; whichever lands first creates the row, the other fills it.
**Rules:** a `crm` row does not create a lead, does not start the first-reply timer wrongly: it **does** count as the staff's first reply for "Median first reply" (confirm with Alex and John before building). Not sent to groups.
**Errors (AppError):** `WINDOW_CLOSED`, `NUMBER_NOT_CONNECTED`, `FORBIDDEN`, `NOT_FOUND`, `SEND_FAILED` (with the Meta code mapped to a translated message: rate limit, quality limit, recipient not on WhatsApp).
**Done when:** a staff reply inside the window reaches the phone once, shows ticks that advance, a failure shows a reason and Retry, a client user sees the sent messages and no composer, and every send has one audit row.
**Tests:** fixture replay of sent, delivered, read, failed in any order and duplicated; echo-before-store and store-before-echo; window boundary with a fake clock; double submit; permission matrix (client 403); worker retry and permanent failure with a faked Graph.

## S2 · Templates

**Person story:** As staff, after 24 hours I send an approved template so I can re-open the conversation.
**Screens:** when the window is closed the composer shows a template picker (name, language, preview, variable fields) instead of the text box.
**Rules:** the worker caches the WABA's approved templates (`GET /{waba_id}/message_templates`) hourly, with its status; only `APPROVED` are offered. Variables are validated against the template. Creating or editing templates stays in Meta Business Manager. A template that gets paused or rejected disappears from the picker at the next refresh.
**Errors:** `TEMPLATE_NOT_APPROVED`, `TEMPLATE_VARIABLES_INVALID`.
**Done when:** a template send outside the window works and shows ticks like S1; an unapproved one cannot be sent.
**Tests:** variable validation, cache refresh, status change between pick and send.

## S3 · Send a photo

**Replaced by R15 (proposed 2026-12-22): media and documents, receive and send. Build R15 S2 instead of this section.**

**Depends on R7.** Staff attach one image (jpeg or png, up to 5 MB). The route uploads it to Meta (`POST /{phone_number_id}/media`), then sends it with an optional caption, inside the window only. The sent photo is stored in `wa_media` like a received one. Done when it shows in the thread for staff and for the client user. Tests: size and type limits, upload failure.

## Dependencies

F3a, F3b (real history import verified), R7 (for S3). Change order signed, PRD and `CLAUDE.md` "Never" line updated first.

## Out of scope

Bulk or broadcast sending; scheduled messages; auto-replies or bots; automation rules that send; creating templates; audio, video, documents, stickers, location, buttons, lists, catalog, payments; calling; sending from a number that has not been messaged first; group chats; read-receipt privacy settings; message edit or delete. Delete for the customer: Meta's Cloud API has no endpoint for it (checked 2026-12-21), so it is not offered; a CRM-only delete would mislead and is not built.

Rules: one dev builds a whole feature top to bottom. Gate: `node scripts/verify.mjs`.
