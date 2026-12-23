# R7 · WhatsApp photos in chats, and delete a number

Owner: A (Alex) · full stack (web + api + db + tests) · Release: none (an **Extra**, Extras #7 "WhatsApp media download and storage", asked for by the owner on 2026-12-18) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

Quick spec. Two small sub-features on the WhatsApp integration card. Photos only: audio, video, documents and stickers stay a typed label.

> **Extended by [R15](R15-whatsapp-media-and-documents.md) (2026-12-22):** documents, videos and voice notes are now stored and shown too (16 MB cap), a reply can carry one photo, video or document, and the delete-number counts say *files*, not photos. The photo rules below still hold.

## Goal

A chat shows the photos people sent, for live messages and for the 6-month history. On the WhatsApp card, each number has **Disconnect** and **Delete**. Delete removes the number, its chats, messages, photos and the contacts that came from it, after a confirmation.

## Today

- Photos arrive as `wa_messages.type = 'image'` with only the caption in `text`; the Meta media id is dropped in `payload.ts` (`mapType`). The inbox shows the label `inbox.json → image: "Photo"`.
- Disconnect exists per number (`disconnectWhatsAppNumber`, `service.ts`): the row, chats and messages stay, the token is removed, the app is unsubscribed when no other number on that WABA is still attached.
- Nothing deletes a number. `wa_conversations` and `wa_messages` reference `wa_numbers` with `on delete cascade`. `deleteContact` (`contacts/delete.ts`, R5) already deletes a person, their leads and chats, and writes `deleted_lead_keys` tombstones.
- `legal.json` (`l7`) says media is not downloaded or stored. It must change with this spec.
- R5 already stores a small image as `bytea` on `projects`. Same approach here: no object storage, no new dependency.

## Locked decisions

| # | Decision |
|---|---|
| D1 | Photos only (`image`). Max 5 MB each; larger or other types stay a label. |
| D2 | Stored in Postgres as `bytea` in a new table `wa_media`, never in logs or alerts. Cascades with the message. No object storage, no dependency. |
| D3 | The worker downloads the photo (Graph: media id, then the short-lived URL, with the WABA token). A failed or expired download keeps the label and retries a few times. Old history photos Meta no longer serves stay a label. |
| D4 | Photos are served only through the BFF, checked per project by RLS (staff, and the client user of that client). `Cache-Control: private, no-store`. No tenant data cached. |
| D5 | **Delete** is `integration.manage` (as Disconnect), one confirmation dialog that shows the counts (chats, messages, photos, contacts). It does not ask to type a name. |
| D6 | Delete first runs the Disconnect steps for that number (token and unsubscribe when it is the last number on the WABA), then removes data. |
| D7 | Delete removes the contacts whose WhatsApp chats exist **only** on this number, with their leads, by the existing `deleteContact` logic (tombstones included, so a source that sends them again is ignored). A contact who also chats on another number of the client stays; only this number's chat goes. |
| D8 | The audit log stays. One audit row, no phone numbers or text in `meta`. |
| D9 | Spectrum primary stays **Connect**. Disconnect and Delete are secondary; Delete uses the danger role, not a new colour. |

## Sub-features

| # | Sub-feature | Est. |
|---|---|---|
| S1 | Photos: store and show | 1 d |
| S2 | Delete a number | 0.5 d |

## Shared by all sub-features

- Tables: `wa_media` (new), `wa_numbers`, `wa_conversations`, `wa_messages`, `contacts`, `leads`, `deleted_lead_keys`.
- Routes (api): `GET /projects/:projectId/whatsapp/messages/:messageId/media`, `DELETE /projects/:projectId/whatsapp/numbers/:numberId`.
- Permissions: media read follows inbox read; delete is `integration.manage`.
- Audit: new action `whatsapp.number.deleted` (contracts commit, tell John).
- Files: `api/src/modules/whatsapp/{payload,record-message,media,service,routes,schema}.ts`, `api/src/worker/jobs/wa-media.ts`, migration, `web/src/components/integrations/whatsapp-*.tsx`, inbox thread bubble, `web/messages/en/{inbox,integrations,legal}.json`.

## S1 · Photos

**Person story:** As staff or a client user, I see the photo in the chat, so I know what the customer sent.
**Schema:** `wa_media(message_id pk fk wa_messages cascade, project_id, media_id, mime, bytes bytea, size, status 'pending'|'ready'|'failed', attempts, created_at)`. Declares `client_access: read` like `wa_messages`. Append-only barrel.
**Ingest:** `mapType` keeps the media id and mime for `image`. `recordMessage` inserts a `pending` `wa_media` row in the same transaction as the message and queues `wa.media.fetch` after commit. The history media follow-up (A5 upgrade) fills the id on the existing row.
**Worker:** `wa.media.fetch { messageId }`: skip if ready; fetch metadata then bytes with the WABA token; reject over 5 MB or non-image mime; store; set `ready`. Backoff on 429/5xx; after the attempt limit set `failed`. A sweep re-queues `pending` rows with no live job (same pattern as the webhook sweep).
**Route:** returns the bytes with the stored mime, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`. 404 when not ready.
**Screens (web):** the thread bubble shows the image (rounded, max width, caption under it, click opens it larger in the existing `Modal`) when `ready`; the "Photo" label while `pending` or `failed`. The chat list preview keeps the label. Alt text from the caption or the translated label. RTL: logical classes only.
**Rules:** no photo bytes, ids or captions in logs. Update `legal.json` `l7` to say photos are stored and shown to the client's own team.
**Errors:** download failure shows the label, never an error to the person.
**Done when:** a live photo and a history photo show in the thread; a failed one shows the label; a client user sees only their own client's photos; `legal.json` is updated.
**Tests:** fixture replay with an image message (live, history placeholder then follow-up, duplicate); worker fetch with a faked Graph (ok, expired, too big, wrong mime); route RLS test (other client gets 404).

## S2 · Delete a number

**Person story:** As a manager or super admin, I delete a number I connected by mistake, so its chats, photos and people are gone from the CRM.
**Screens (web):** each number row gets **Disconnect** (shown while attached) and **Delete** (always). Delete opens the confirmation `Modal`: "Delete {label}? This removes N chats, M messages, P photos and K contacts. This cannot be undone." Buttons: Cancel, Delete.
**Route:** `DELETE /projects/:projectId/whatsapp/numbers/:numberId` → `{ chats, messages, photos, contacts }`.
**Service (one transaction):** `assertCan('integration.manage')` → disconnect steps (D6) → find contacts whose chats are only on this number (D7) → `deleteContact` logic for each → delete the `wa_numbers` row (cascades chats, messages, media) → one audit row → `emitChange` for the inbox. A second call on a missing number returns `NOT_FOUND`.
**Rules:** the token removal and Graph unsubscribe run after the commit and a failure is logged and alerted like Disconnect (`unsubscribe_failed`); the data is already gone. The client's other numbers are untouched.
**Errors:** `NOT_FOUND`, `FORBIDDEN`; the person sees the translated message.
**Done when:** after Delete, no row for that number remains in `wa_numbers`, `wa_conversations`, `wa_messages`, `wa_media`; contacts only reachable through it are gone; a contact on another number stays; the hub shows the remaining numbers.
**Tests:** integration test counts per table before and after; shared-contact case; permission (client role gets 403); the Graph failure path.

## Dependencies

F3a, F3b merged. Contracts commit first (`whatsapp.number.deleted` audit action, delete response shape), then `node scripts/sync-contracts.mjs`.

## Out of scope

Audio, video, documents, stickers; sending media; OCR or image search; media for the Meta/TikTok lead forms; object storage; an undo for Delete; deleting from the Meta side (the person still removes the link in the WhatsApp Business app).

Rules: one dev builds a whole feature top to bottom. Gate: `node scripts/verify.mjs`.
