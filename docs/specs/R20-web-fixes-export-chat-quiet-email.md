# R20 · Web fixes: large lead export, corrected chat reply, no email for a quiet connection
Owner: A (Alex) for S2 and S3, B (John) for S1 (leads module). One person may build all three after telling the other. · Extra, asked for by Vansh 2026-12-28 · Est. 1.5 d · Tracker: none

## Goal
A person can export up to 10,000 leads, a corrected chat reply is never lost without a word, and nobody gets an email just because a connection had no leads for 14 days.

## Sub-features
| # | Sub-feature | Where | Est. |
|---|---|---|---|
| S1 | Export more than 1,000 leads | api | released (tests completed here) |
| S2 | A corrected chat reply is not lost | web | 0.5 d |
| S3 | No email for "no leads in 14 days" | api | 0.75 d |

## Shared by all sub-features
- These are faults of the **live web**, not of the phone app. Build from `origin/master`, not from `app-changes`. S1's fix is released (on `master`: `73e7995f`, `6a153f26`); S2 and S3 are built on `r20-web-fixes`.
- No migration, no new dependency, no new environment variable, no change in `contracts/`, no new route or permission.
- One commit per sub-feature, prefix `R20:`. Each fix has a test that fails without it.
- **Nothing is pushed or released until Vansh says so.** Then the normal route applies: `node scripts/verify.mjs`, push to `master`, check on staging, release. This spec does not bring `app-changes` to `master` or `main`.

---

## S1 · Export more than 1,000 leads
**Person story:** As a manager or a client user, I can export all the leads in my filter, so that I get the whole list and not an error.

**What goes wrong today:** The web asks the api for 1,000 leads at a time. With more than 1,000, the api sends a "continue from here" date that ends in `+00:00`. The api's own response check accepts only a date that ends in `Z`, so the first request fails and there is no file. With 1,000 or fewer there is no such date, which is why small exports work.

**Fix (released):** In `api/src/modules/leads/export.ts` the date is written in UTC with microseconds and a `Z`. It is on `master`: `73e7995f`, and `6a153f26` also checks the 10,000 limit on every page.

**Rules**
- Microseconds stay. Without them, leads created in the same millisecond could be skipped or repeated.
- The limit of 10,000 leads, the audit rows and who may export do not change.

**Done when**
- [x] A filter with 2,500 leads gives one file with 2,500 leads: each exactly once, newest first.
- [x] Exactly 1,000 and 1,001 leads both work.
- [x] More than 10,000 leads still gives today's "too many" message, not half a file.
- [x] A client user's file holds only its own client project.

**Tests:** api: `leads/export.test.ts`, the pages of 2,500 leads (leads with the same creation time included), 1,000 and 1,001, the limit and the client user. web: `app/api/export/[kind]/route.test.ts`, three pages give one file with one header line, and the "too many" message gives no file.

---

## S2 · A corrected chat reply is not lost
**Person story:** As someone replying in the Inbox, when a send seems to fail and I change my text, I am never told it was sent when only my first text went out.

**What goes wrong today**
1. The person sends "Price is 500". The api stores it, but its answer is lost on the way. The box shows "The message was not sent."
2. The person changes it to "Price is 550" and sends again. The box still uses the same `clientRequestId`.
3. The api sees that id again, returns the first message with `duplicate: true` and ignores the new text.
4. The web does not look at `duplicate`. It empties the box as if all went well. The customer has "Price is 500".

A second fault in the same place: if the call itself breaks (no network), `submit()` in `web/src/components/inbox/message-composer.tsx` has no `catch`, so the box can stay on "Sending".

**Fix (web only):** `message-composer.tsx`, and `web/src/lib/whatsapp-upload.ts` so an upload also returns `duplicate`.

**Rules**
- **The id stays the same after a failed send, also when the text changes.** A new id on every edit would be simpler, but the customer could then get both the wrong and the corrected text without the sender knowing.
- The box remembers every text (or caption) it tried with the current id.
- What happens when the api accepts a send:

| `duplicate` | Texts tried with this id | Result |
|---|---|---|
| `false` | any | Sent. The box empties, as today |
| `true` | all the same | It had been sent already. The box empties, as today |
| `true` | not all the same | **Keep the text in the box**, refresh the chat, show the message below and take a new id, so the next Send goes out as a new message |

- Message (catalog key `inbox.thread.composer.earlierSent`): "An earlier version of this message was already sent. Check the chat, then press Send if you still want to send this one."
- It is shown as a notice, not as an error, and is read out by a screen reader. It goes away on the next edit or send.
- Compare the texts as they are sent: trimmed.
- The same rule covers the caption of a photo, video or document. The chosen file also stays in the box.
- Choosing another file or pressing Remove keeps giving a new id, as today. The remembered texts are emptied with it.
- A call that breaks counts as a failed send: "The message was not sent. Try again.", the text stays and the box can be used again.
- Nothing is ever sent again by itself.
- Each chat keeps its own text, file, id and notice. None of them shows, or sends, under another chat.

**Done when**
- [x] First answer lost, text corrected, Send: the corrected text stays in the box with the notice. The next Send delivers it once.
- [x] First answer lost, same text sent again: the customer gets one message and the box empties.
- [x] The first send never reached the api, text corrected, Send: only the corrected text is sent, with no notice.
- [x] Texts A, then B, then B again, with the first two answers lost: the notice appears.
- [x] A changed caption follows the same rule.
- [x] With no network the box does not stay on "Sending".
- [x] A double click still sends one message.

**Tests:** `message-composer.test.tsx`, one per line above. The existing api tests in `whatsapp/send.test.ts` stay as they are.

**Phone app:** it has the same fault (M23-45). Its fix should follow this same table, so web and phone behave alike. That is built on `app-changes`, not here.

---

## S3 · No email for "no leads in 14 days"
**Person story:** As a client user or the agency, I get an email only when a connection really has a problem, not because no lead came in for 14 days.

**What happens today:** The check that runs every five minutes marks a connection "Needs attention" with the note `no_leads_14_days`. It then emails the alert inbox **and every active user of that client project**: "A … connection is at risk". A quiet campaign is not a fault.

**Fix:** `api/src/modules/integrations/hub/health-check.ts`, with one helper `isQuietNote()` next to `quietHealth()` in `_shared/health.ts`. It matches `no_leads_<number>_days`, so it holds if the number of days changes.

**What stays and what goes**
| | No leads in 14 days | Any other reason |
|---|---|---|
| "Needs attention" and its note on the Integrations page | stays | stays |
| Bell in the CRM | stays | stays |
| Audit row and live update of the screen | stays | stays |
| **Email to the alert inbox** | **never** | stays |
| **Email to the client's users** | **never** | stays |

**Two traps: without these, real problems would go silent too**
1. **A real problem on a connection that is already quiet.** Today an email goes out only when the *state* changes. "No leads" and "the token expires in 5 days" are both "Needs attention", so the state does not change and no email would ever be sent. Rule: also alert (bell and email) when the note goes from "no leads" to any other "Needs attention" reason.
2. **"No leads" hiding the real reason.** When two reasons are equally serious, the first in the list wins. In `checkOne` that can be "no leads" before `webhook_errors`, and in `tiktok/health.ts` before the refused webhook. Rule: "no leads" always comes last among "Needs attention" reasons, in the shared `worstOf` and in TikTok's own `worst`.

**Rules**
- Moving from a real reason back to "no leads" sends no email.
- A daily change such as `expires_in_6_days` to `expires_in_5_days` still sends nothing.
- The limit of three alerts an hour per connection stays.
- It covers every platform that uses this check: Meta, Google, TikTok, LinkedIn and Snapchat, and any added later.
- The Integrations card says in words why it needs attention, also for `no_leads_14_days` and `webhook_errors`.
- The quiet note does not stop TikTok from recording an unreadable form file (`zip_skipped`).
- **WhatsApp does not change.** Its email "The WhatsApp Business app was not opened for about 14 days" also mentions 14 days, but there WhatsApp has really dropped the link and new messages may not arrive. That email stays.
- Emails already sent or already in the queue are not touched.

**Done when**
- [x] A connection that reaches 14 days without a lead shows "Needs attention" on the Integrations page and in the bell, and no email is queued for anyone.
- [x] The same for a new connection that never had a lead.
- [x] A quiet connection whose token is about to expire sends one email, with the expiry as its reason.
- [x] A quiet connection with webhook errors shows `webhook_errors` and sends one email.
- [x] A quiet connection that breaks (`broken`) sends one email.
- [x] A second check right after any of these sends nothing.
- [x] The WhatsApp emails are the same as before.

**Tests:** `hub/health-check.test.ts`, one per line above, checking the queued emails and the bell rows. `_shared/shared.test.ts` for `isQuietNote` and the order in `worstOf`. `tiktok/health.test.ts` for the refused webhook on a quiet account.

**After the release:** a connection that is quiet today and hides a real problem will send **one** email on the first check. That is expected.

**Docs:** update "A connection looks broken" in `docs/HANDOVER.md`, which says one email is sent per state change.

---

## Final check before release
- [x] `node scripts/verify.mjs` passes.
- [ ] On staging: export more than 1,000 leads, send a reply and a corrected reply, and open the Integrations page of a quiet connection.
- [ ] No test uses a real client project, a real customer number or production.

## Dependencies
None. S1 and its stricter limit check (M22-04) are on both `master` and `app-changes`. When `master` is next merged into `app-changes`, keep both sets of tests.

## Out of scope
- An on/off setting for emails, another number of days, or a daily summary email.
- Removing the "Needs attention" badge or the bell for a quiet connection.
- Push on the phone for a quiet connection (push is off; decide it before push is switched on).
- Exports above 10,000 leads.
- Sending a failed message again automatically.
