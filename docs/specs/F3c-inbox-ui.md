# F3c · WhatsApp inbox UI
Owner: A (Alex) · full stack (web + api + db + tests) · Days 12–13 · Release 2 · Tracker: F3.6, F3.7 · PRD: [F3](../PRD.md#f3)

> Ownership changed: A (Alex) builds this feature end to end, web and api. Where "Files touched" below splits files between A and B, read it as a list of paths only.

## Goal
The team reads every tracked chat in one read-only inbox. A client user reads its own client's chats in the same inbox, read-only.

## Acceptance criteria
- [ ] Inbox is read-only: tabs Unread/All, number chips, search, thread, MQL/SQL/Not qualified buttons; no send box; media shown as typed placeholder.
- [ ] Assign and internal notes are done in the lead drawer (F4b), SHARKX only; the inbox shows neither.

## Layout since 2026-12-25 (approved mockup)
- Two panels side by side (chats 400 px, 340 px under 1100 px; conversation), one at a time on a phone.
- The WhatsApp number is a menu at the end of the search field and replaces the number chips: "All numbers" first, then each number with its phone, its connection in words and its unread chats. While all numbers are shown, each chat row names its number.
- Tabs are one segmented control. The header has the qualification pills, Open lead (or Mark as lead), star and delete. Our messages are Indigo in both themes.
- Behaviour, URL parameters, polling and the api are unchanged.

## Data model / API / job changes
- Reads wa_conversations/wa_messages through `modules/whatsapp/inbox/*` (F3c owns list/thread; F3b tables).
- Per-user read markers in `wa_conversation_reads` (migration 0011).
- Notes via `GET/POST /leads/:id/notes` (`chat.note`, staff); assignment via leads service (`lead.assign`).
- Refresh: BFF poll every 5 s (`pollingSource`); F14a will add `eventsSource` for change_feed `message`/`health`/`lead`.
- Unread = inbound after `GREATEST(marker, number.onboarded_at)`.

## Files touched
- Alex (full stack): `api/src/modules/whatsapp/inbox/*`, `api/src/modules/leads/notes.ts`, contracts `inbox.ts` + note shapes, web `components/inbox/*`, `lib/inbox/*`, BFF routes, `messages/en/inbox.json`, e2e stubbed inbox
- John (one-line / support, own commits): nav `READY`, i18n `inbox` module, e2e `fake-api`/`fixtures`, lead-drawer notes section

## Dependencies
F4b; F3b runs in parallel (build against `tests/fixtures/whatsapp` until it merges).

## Edge cases
- Long threads paginate upward; day separators in project time zone.
- Chat on a disconnected number stays readable with a banner.
- Notes, assignment and owner are never returned to client users (API projection and RLS) or included in exports.
- Mobile: list → thread → details as stacked views.

## Out of scope
Composer/sending, starred chats, keyboard shortcuts, media download.

## Test plan
- Component tests: tabs counts, number filter, search.
- Permission: a client user of another client gets nothing; a client user never receives notes or owners.
