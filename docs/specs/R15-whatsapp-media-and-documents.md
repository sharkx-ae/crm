# R15 · WhatsApp media and documents in the inbox (receive and send)

Owner: A (Alex) · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD (extends [F3](../PRD.md#f3), R7 and R8)

**APPROVED 2026-12-22 by the owner** (decisions D1–D11 and the id R15 confirmed; sending is a change order like R8). This spec **replaces R8 S3** (send a photo): R8 S3 is not built on its own.

## Goal

In a WhatsApp chat, staff and the client's own users see the documents, videos and voice notes a customer sends (not only photos), and can send a photo, a video or a document back, from the same number, inside the 24 h window.

## Today

- **Receive:** photos only (R7). `payload.ts` `mapType` keeps the media id and mime for `image`; `record-message` inserts a `pending` `wa_media` row; `wa.media.fetch` downloads it (Graph media id → short-lived URL → bytes, WABA token) into `wa_media.bytes` (`bytea`, max 5 MB, `image/jpeg|png|webp` sniffed from the bytes). The BFF serves it at `GET /api/projects/:projectId/messages/:messageId/media` (`private, no-store`, `nosniff`, sandbox CSP). Audio, video, document and sticker messages are stored with their `type` but show only a label.
- **Send:** text only (R8 S1). `POST …/conversations/:id/messages` stores a `pending` `crm` row and queues `wa.message.send`; the worker calls Graph, stores the wamid, receipts move the ticks. Window, number health, `whatsapp.send`, audit, rate limit, double-submit and the no-double-send rules all exist.
- **Limits in the code:** `MAX_MEDIA_BYTES` and `MAX_GRAPH_RESPONSE_BYTES` are 5 MB (`graph.ts`); api `bodyLimit` is 256 KiB by default (CSV and webhooks override per route); `waMediaType` allows three image types only.

## Meta rules this spec must respect

| Rule | Effect |
|---|---|
| Supported types and Meta's size caps: image jpeg/png 5 MB · video mp4/3gpp 16 MB (H.264 + AAC) · audio aac/amr/mp3/m4a/ogg-opus 16 MB · document pdf/txt/doc(x)/xls(x)/ppt(x) 100 MB · sticker webp 100–500 KB | The CRM accepts only these types, and only up to its own cap (D2). |
| Sending media: upload the file to `POST /{phone_number_id}/media` (multipart), get a media id, then send `{ type, <type>: { id, caption?, filename? } }` | The worker uploads, then sends. The upload is not a message: repeating it never reaches the customer. |
| Received media URLs are short-lived; Meta keeps media only for a limited time | Download soon after the webhook (as R7). Old history media Meta no longer serves stays a label. |
| Free-form messages (media included) only within 24 h of the customer's last message | Same window as R8: the attach button is off outside it. |
| Captions: image, video and document only (not audio) | No caption field for audio. |

## Locked decisions (PROPOSED: confirm with the owner)

| # | Decision |
|---|---|
| D1 | **Receive:** documents, videos and audio (voice notes included) are stored and shown, like photos. Stickers and locations stay a label. |
| D2 | **One cap for every stored file: 16 MB.** Files stay in Postgres (`wa_media.bytes`), as R7 decided: no object storage, no new dependency. A received document over 16 MB (Meta allows 100 MB) is not downloaded: the bubble shows the file name, the size and "Too large to show here. Open it on the phone." Owner to confirm: a higher cap would need object storage (a new service and dependency). |
| D3 | **Send:** one file per message: a photo (jpeg/png ≤ 5 MB), a video (mp4/3gpp ≤ 16 MB) or a document (pdf, txt, doc, docx, xls, xlsx, ppt, pptx ≤ 16 MB), with an optional caption. Sending audio files, recording voice notes and stickers are out of scope. |
| D4 | Same people and rules as R8: `whatsapp.send` (staff, and the client's own users on their own project), one message to someone who wrote first, inside the 24 h window, from a connected number. No bulk, broadcast, scheduled or automated sending. |
| D5 | **The file type is decided from the bytes, never from the name or the browser's type.** A file whose bytes do not match an allowed type is refused (send) or not stored (receive). Never stored or served: svg, html, scripts, executables, archives. |
| D6 | **Documents are always served as a download** (`Content-Disposition: attachment` with a safe file name), never shown inline. Images, video and audio are served inline with their sniffed type. Every response keeps `private, no-store`, `nosniff` and the sandbox CSP. No virus scanning (out of scope): the download carries the original name and type only. |
| D7 | The file name is kept for documents (shown and used for the download), cleaned: no path, no control characters, at most 120 characters. It is customer content: never logged, never in an alert or audit `meta`. |
| D8 | The upload goes browser → BFF route handler (raw bytes, not a Server Action: Server Actions cap the body at 1 MB) → api route with a per-route `bodyLimit` and an `application/octet-stream` parser (Fastify built-in, no multipart dependency). The worker builds the multipart body for Meta with Node's `FormData` and `Blob`. |
| D9 | The bytes are stored when the message is queued (`wa_media`, `ready`), so the sent file shows in the thread at once, with the R8 ticks. The worker uploads to Meta, then sends. The no-double-send marker of R8 is set right before the send call, not before the upload. |
| D10 | Spectrum primary on the thread view stays **Send**. Attach is an icon button (paperclip, 1.5 stroke), secondary. |
| D11 | Storage grows with media. Delete chat and Delete number already cascade to `wa_media`. The R7 delete counts say "files", not "photos". |

## Sub-features

| # | Sub-feature | Est. |
|---|---|---|
| S1 | Receive documents, videos and voice notes: store and show | 1.5 d |
| S2 | Send a photo (replaces R8 S3) | 1.5 d |
| S3 | Send a video or a document | 1 d |

## Shared by all sub-features

- **Tables:** `wa_media`: add `file_name` (text, null) and widen the stored types; the `bytes` column stays. No change to `wa_messages` (its `type` already has `audio`, `video`, `document`).
- **Contracts (own `contracts:` commit first, tell John, then `node scripts/sync-contracts.mjs`):**
  - `waMediaType`: add `video/mp4`, `video/3gpp`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/amr`, `application/pdf`, `text/plain` and the six Office types.
  - `waChatMessage`: add a `file` object (`name`, `size`, `mime`; null when not a file). Keep `media` (the state) as it is.
  - New `waSendMediaRequest`: query `clientRequestId`, `caption?`, `fileName`; body = the bytes.
  - `waSendResponse` is reused.
  - `waNumberDeleteCounts.photos` → `files` (or add `files` and keep `photos` until web moves over).
- **Routes (api):**
  - `GET /projects/:projectId/whatsapp/messages/:messageId/media` (existing; now every type, with `Content-Disposition` for documents).
  - `POST /projects/:projectId/whatsapp/conversations/:conversationId/media` (new; `bodyLimit` 16 MB + headroom; octet-stream parser).
- **BFF:**
  - `web/src/app/api/projects/[projectId]/messages/[messageId]/media/route.ts` (extend: type and disposition headers).
  - New `web/src/app/api/projects/[projectId]/conversations/[conversationId]/media/route.ts` (POST, streams the body through with the session).
- **Worker:**
  - `wa.media.fetch` (extend to every type).
  - `wa.message.send` (extend: upload then send when the row has a file).
- **Graph:**
  - `downloadMedia` with a per-type cap.
  - New `uploadMedia(phoneNumberId, bytes, mime)` → media id.
  - `sendMediaMessage(type, mediaId, caption?, fileName?)` → wamid.
  - Both are called only from `send-worker.ts` (update the `wa-boundaries` guard to allow exactly these).
- **Permissions:** read follows inbox read (`chat.read`); send is `whatsapp.send`. **Audit:** `whatsapp.message_sent` / `whatsapp.message_failed` as R8, `meta.type` = `image` | `video` | `document`. Never the file name, caption or bytes.
- **Files:**
  - api: `api/src/modules/whatsapp/{payload,record-message,media,media-fetch,graph,send,send-worker,schema}.ts`, `inbox/{routes,thread,photo}.ts`, migration.
  - web: `web/src/components/inbox/{message-bubble,message-photo,message-composer}.tsx` plus new `message-file.tsx`, `web/messages/en/inbox.json`.

## S1 · Receive documents, videos and voice notes

**Person story:** As staff or a client user, I see a document, video or voice note a customer sent, so I don't have to open the phone.
**Ingest:** `mapType` keeps the media id, mime and (documents) file name for `audio`, `video`, `document`, as it does for `image`. `recordMessage` adds the `pending` `wa_media` row in the same transaction; history placeholders and follow-ups merge as for photos.
**Worker:** `wa.media.fetch` reads Meta's metadata first. If the size is over the cap (D2), it sets `failed` with reason `too_large` and does not download. Otherwise it downloads with the type's cap, sniffs the bytes (D5), stores and sets `ready`. Retries and sweep stay as R7.
**Screens (web):**
- **Video:** `<video controls preload="none">` with the caption under it.
- **Audio / voice note:** `<audio controls preload="none">`.
- **Document:** a card with a file icon (by type), the file name (`UserText`), the size, and a **Download** link (secondary).
- **States:** `pending` shows the typed label with "Loading"; `failed` shows the label; `too_large` shows the name, the size and "Too large to show here. Open it on the phone."
- **Elsewhere:** the chat list preview keeps the typed label. RTL: logical classes; the file name in `bdi dir="auto"`.

**Rules:** client users see the files of their own client only (RLS, same 404 as unknown). Nothing about the file is logged.
**Errors:** a missing or another client's file → 404, empty body.
**Done when (built and tested 2026-12-22):** a received PDF, MP4 and voice note show for staff and for the client user; a 20 MB document shows "Too large"; a file whose bytes don't match its type is not stored.
**Tests:**
- Fixture replay of each type (live, history placeholder then follow-up, duplicate).
- Worker with a faked Graph: ok, too large by metadata, too large by bytes, wrong bytes for the type, expired URL.
- BFF headers: attachment for documents, inline for video and audio, nosniff, no-store.
- Route RLS: another client gets 404.

## S2 · Send a photo

**Person story:** As staff or a client user, I attach a photo to my reply so the customer gets it on WhatsApp.
**Screens (web):**
- **Attach button:** a paperclip icon button next to Send opens the file picker (`accept` = the allowed types). It is off with the reason when the window is closed or the number is not connected (same `composerBlock`).
- **Before sending:** a chip shows the name and size, with Remove. The text box becomes the caption (max 1024 characters).
- **Send:** uploads, then shows the photo in the thread with the clock, then the ticks.
- **Errors:** too large, wrong type and failed upload are shown under the box with the file kept.
- **Client users** with `whatsapp.send` see the same.

**BFF → api:** `POST /api/projects/:projectId/conversations/:conversationId/media?clientRequestId=…&fileName=…&caption=…` with the raw bytes → `POST /projects/:projectId/whatsapp/conversations/:conversationId/media`. The api:
- checks `can('whatsapp.send')`, the rate limit, the window and the number;
- sniffs the bytes and checks the size;
- in one transaction, inserts the `pending` `crm` row (`type` from the sniffed type, `text` = caption) and the `ready` `wa_media` row (bytes, mime, size, file name), writes one audit row and queues `wa.message.send`.

The same `clientRequestId` returns the existing message (double click = one send).
**Worker:**
1. Upload to `/{phone_number_id}/media`. A failed upload is retryable; Meta has not received a message yet.
2. Store Meta's media id on `wa_media`.
3. Set the `sending` marker, send `{ type: 'image', image: { id, caption } }`, store the wamid.
4. All R8 rules apply: unreadable 2xx = `unconfirmed`, stuck rows swept, receipts forward only, echo merge under the contact lock.

**Errors (AppError):** `CONFLICT` reason `window_closed` | `number_not_connected` (as R8); `VALIDATION` field `file` reason `too_large` | `type_not_allowed`; `FORBIDDEN`; `NOT_FOUND`.
**Done when (built and tested 2026-12-22):** a staff photo inside the window reaches the phone once and shows ticks; a client user can send on their own project only; a 6 MB or a non-image file is refused with a reason; every send has one audit row with no file name.
**Tests:**
- Bytes sniffing (a png renamed .pdf, a pdf renamed .jpg, an svg).
- Size boundaries.
- Double submit.
- Window boundary.
- Permission matrix: a client user on another project gets 404.
- Worker with a faked Graph: upload ok then send ok; upload 5xx retried; send unreadable 2xx = unconfirmed; permanent refusal = failed.
- Composer: attach, remove, caption, error states.

## S3 · Send a video or a document

**Person story:** As staff or a client user, I send a brochure (PDF) or a short video in the chat.
**Same as S2** with the type rules of D3:
- **Video:** mp4/3gpp ≤ 16 MB, caption allowed.
- **Document:** pdf, txt and the Office types ≤ 16 MB; the caption and the cleaned file name are sent (`document: { id, caption, filename }`).

The sent file shows in the thread as a received one does (S1 bubbles), with the R8 ticks.
**Done when (built and tested 2026-12-22):** a PDF and an MP4 sent from the CRM reach the phone once, with the file name kept for the PDF; a 17 MB file and a `.exe` renamed `.pdf` are refused.
**Tests:** sniffing per type (docx and xlsx are zip containers: check the Office marker, not just "zip"), size boundaries, file-name cleaning (path, control characters, length), worker payload per type.

## Dependencies

R7 (photos: `wa_media`, fetch worker, BFF route) and R8 S1 (send pipeline, ticks, window, no-double-send). Owner approval and the change order first; update PRD F3 and the `CLAUDE.md` WhatsApp line ("one-to-one reply") to say a reply may carry one file.

## Out of scope

Recording voice notes in the browser; sending audio files, stickers, locations, contacts, buttons, lists or templates; more than one file per message; files over 16 MB (stored or sent); object storage; virus scanning; previews of documents (first page, thumbnails); editing or deleting a sent file; media in automation or bulk sends; Meta/TikTok lead-form attachments.

Rules: one dev builds a whole feature top to bottom. Gate: `node scripts/verify.mjs`.
