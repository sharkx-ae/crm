# M10 · Bring the app in line with the web changes of 21 to 26 December 2026

Owner: M (mobile) · Branch: `app-changes` · Parents: [M0](M0-mobile-app.md), [M0d](M0d-mobile-design.md) · Web specs: [F3c](F3c-inbox-ui.md), [R11](R11-pipeline-ui.md), [R13](R13-overview-ui.md), [R16](R16-client-owners-and-b2b.md), [R17](R17-client-in-many-projects.md), [R18](R18-contact-cards-and-lead-fields.md) · Tracker: none

**Updated 2026-12-26:** S7 (owners and tasks for client users), S8 (one client user in several client projects) and S9 (new lead fields, quick name edit, the person block) are new. S4 and S6 now say what a client user sees since R16.

## Goal

Between 21 and 26 December 2026 the web got a new Overview (R13), WhatsApp replies and files (R8, R15), a new Inbox, new lead cards on the pipeline (R11), and a rule change: **a WhatsApp chat is not a lead until a person marks it**. Client users can now own leads and tasks (R16) and be in several client projects (R17), and leads have three new fields (R18). This spec lists what the app must change so that both look and behave as one product.

**Same look, phone behaviour.** Copy the card anatomy, colours, marks, order and wording. Do not copy web layouts: M0d still rules, so a web dropdown becomes a bottom sheet and nothing depends on hover.

It was written by comparing the web code with `app-changes` at `1742ef9`. "Today" means what the app does at that commit.

## Before you start

1. Merge `origin/master` into `app-changes`, once the web commits titled `F3c: inbox redesign...` and `F10a: delete a client user...` are on it.
2. `app-changes` has its own migration `0027`, and `master` already has `0027` to `0029`. Delete the branch's file, its snapshot and its journal entry, then run `db:generate` again so it becomes the next free number.
3. Run `node scripts/sync-contracts.mjs`. S7 to S9 use the new fields.
4. Build **S7's contract fix, then S8, then S1 to S6, then the rest of S7 and S9**. The first two come first because the app breaks or hides data without them; the others are looks and additions.

| # | What | Api work |
|---|---|---|
| S1 | Mark as lead, and marking from the chat | One new `/m/v1` route |
| S2 | WhatsApp number filter | None |
| S3 | Inbox and chat look | None |
| S4 | Lead card, source marks, status pills | None |
| S5 | Overview | None |
| S6 | Lead detail | None |
| S7 | Owners and tasks for client users | None: the task routes check `task.manage`, which opens to client users once `master` is merged |
| S8 | One client user in several client projects | None |
| S9 | New lead fields, quick name edit, the person block | One new `/m/v1` route |

No new packages are needed.

## Reference screens

Web at 360 px, sample data. Use them for look and order, not for exact sizes.

| Chat list | Number menu (a sheet in the app) | Chat |
|---|---|---|
| ![Chat list](../mobile/web-reference/inbox-list.png) | ![Number menu](../mobile/web-reference/inbox-number-menu.png) | ![Chat](../mobile/web-reference/inbox-chat.png) |

A chat that is not a lead yet, on desktop: [inbox-mark-as-lead.png](../mobile/web-reference/inbox-mark-as-lead.png).

---

## S1 · Mark as lead, and marking from the chat

**Why.** New WhatsApp chats no longer create a lead. `chat.lead` is `null` until someone marks the chat. The app has no way to do that today, so a person on the phone cannot turn a new chat into a lead.

**Api.** Add the phone twin of the web route, calling the same service:

- `POST /m/v1/projects/:projectId/whatsapp/conversations/:conversationId/lead`
- Service `markChatAsLead(session, projectId, conversationId)` from the `whatsapp` module; it is not exported from the module's `index.ts` yet, so add it there.
- Action `lead.mark` on the project. Staff and the client's own users may do it.
- Response `markChatAsLeadResponse` → `{ leadId, created }`. No request body. The service writes the audit row, so the route says `audit: 'none'`, as on web.
- Calling it twice is safe: the second call returns the same lead with `created: false`.
- Add it to the parity and route-coverage tests. A client user gets 404 for another client's chat.

**App.** Add one action row under the chat's header, above the messages:

| `chat.lead` | The row shows |
|---|---|
| `null` | One button, **Mark as lead**, with a plus icon (add it to `icon.tsx`). Secondary style: Send stays the one primary button |
| a lead | A status button (dot and status) that opens the existing `lead-mark` sheet, and **Open lead**, which pushes `/lead/[id]` |

- After Mark as lead: show the toast "Marked as a lead.", reload the chat so the row changes, call `inboxStore.bump()`, and refresh the Leads list the next time it opens.
- While it saves, the button shows its loading state and cannot be pressed again.
- **Watch out:** the `lead-mark` sheet reads the lead from `leadStore` and shows nothing if it is not there. From a chat it has not been loaded, so load the lead first, or let the sheet load it.
- After marking a status, the chat row must show the new one without a manual refresh.

**Done when**
- [ ] A new chat can be marked as a lead, and it then appears in Leads.
- [ ] A chat with a lead opens that lead, and its status can be changed from the chat, including Not qualified with a reason.
- [ ] A double tap creates one lead.
- [ ] Offline, the buttons are disabled with a reason, as elsewhere in the app.

## S2 · WhatsApp number filter

**Today.** The app mixes the chats of all numbers and does not say which number a chat is on.

**Api.** Nothing to add. `inboxSummary.numbers` already has the numbers, and the chats route already accepts `numberId`. Only the app's `inboxChats()` type has to allow it.

**App**
- A number button to the **end of the search field**: WhatsApp mark, current choice, down icon. At large text sizes, or when the two do not fit, it moves below the search field.
- It opens a bottom sheet titled "WhatsApp numbers", built with `SheetContent` and `OptionRow`:
  - **All numbers** first, with "2 WhatsApp numbers" under it.
  - Then each number: its label, with the phone number and connection under it, and its unread chats at the end.
  - A number with no label uses its phone number as the name, and the phone is not repeated under it.
- Choosing a number filters the list, keeps the tab and the search, and closes the sheet.
- While **All numbers** is chosen and there is more than one number, each chat row names its number on a third line.
- Disconnected numbers stay in the list: their old chats can still be read.
- If the client project has no number, hide the button.
- If the chosen number was deleted, the button reads "Choose a number". Changing the client project resets the choice.
- The choice lives in memory only.

| `health` | Words | Dot |
|---|---|---|
| `connected` | Connected | `yan.blue` |
| `needs_attention` | Needs attention | `yan.rose` |
| `broken` | Broken | `danger` |
| `not_connected` | Not connected | `inkFaint` |

**Done when**
- [ ] Every tab and the search respect the chosen number.
- [ ] The state is in words, not only in the dot, and a screen reader reads name, state and unread chats.
- [ ] Paging works with a number chosen (`numberId` is part of the list key).

## S3 · Inbox and chat look

### Tabs
Replace the four chips with **one segmented control** on a single track: Unread, All, Recent, Starred. The chosen segment is filled with `raised`. Unread shows its count, for the chosen number or for all of them, and "99+" above 99. At large text sizes the control scrolls sideways instead of cutting words.

### Chat row

| Part | Today | Change to |
|---|---|---|
| Avatar | Every circle is `raised` | Blue, violet or rose, always the same for one contact. Port `personColor(contactId)` from `web/src/lib/design/avatar.ts`. Letters in Deep Void |
| Initials | First and last word; "#" for a phone number | Port `initials()` from the same file, so a contact has the same letters on both |
| Preview | Last message | "You: " in front when the last message is ours (`lastOutboundAt === lastMessageAt`) |
| Unread chat | Bold name | Bold preview too, in `ink` |
| Number | Not shown | Third line, see S2 |

Keep the row's 72 pt minimum height, the count badge and the star as they are.

### Chat header
Show the name, the phone number under it (left out when the name already is the phone number), and "To {number}" for the WhatsApp number, with the star at the end. Keep the system back button.

### Messages
- **Ours** are Yan Indigo and **theirs** are panel with a line, as today. Corner radius 18, with a 6 pt corner at the bottom on the sender's side.
- **Day separators:** a centred pill between days ("15 Jun"). The app has none today.
- **Time zone:** the app shows times in the phone's zone; the web uses the **client project's** zone. Use `project.timezone` for message times and day separators, or the two will disagree.
- **Our messages** say where they came from: "Sent from YAN CRM" (`origin: 'crm'`) or "Sent from the WhatsApp Business app". The second string is in the app's catalog but not used yet.
- **Delivery marks:** use icons beside the time instead of a line of text: clock (sending), one tick (sent), two ticks (delivered), two ticks in `accent` (read), warning in `danger` (not sent). Copy the paths from `web/src/components/inbox/message-status.tsx`. The word stays in the spoken label. A failed message still shows its reason and Retry.

### Import and connection notices
Both use data already in `inboxSummary.numbers`.
- **Import running:** under the tabs, a strip with "Importing chats from {number}", the percentage and a thin bar. Follow the rules in `web/src/components/inbox/sync-bar.tsx`, and hide it at 100%.
- **Number needs attention:** above the list, one `Notice` with the number and the reason. The app cannot reconnect a number, so it says "Fix it on the web portal." and has no button.

**Done when**
- [ ] The same chat has the same initials, colour, preview, day and time on web and in the app.
- [ ] The control, header and rows work at 375 × 667, at 360 × 800 and at 200% text with nothing clipped.
- [ ] The composer, retry, star, paging and photo viewer still work as before.

## S4 · Lead card, source marks, status pills

The web's new pipeline card is the pattern for a lead everywhere. The app has no pipeline board (M0), so the pattern goes to **`LeadCard`** (Leads tab and "Waiting for you"), the lead's detail header, Recent leads and the filter sheet.

### Card order, top to bottom
1. **Name**, the largest text, up to two lines.
2. **Source mark** (22 pt) with the platform's name beside it, and the age at the end of the line.
3. **Campaign**, or the first form answer as today. One line, muted.
4. A thin line, then the **status pill** at the start and the **owner** with an avatar at the end. With no owner: "Unassigned" and a dashed circle.

Since R16 a client user sees the owner too. The client's "Waiting for review" line stays; show it by the role and the status, not by a missing `ownerName`, as the card does today. The whole card opens the lead; do not add drag, a menu or a delete button.

### Source mark and name
- Port `SourceMark` from `web/src/components/leads/source-badge.tsx`, with the shapes in `source-marks.ts`, using `react-native-svg`.
- These are the platforms' own colours, so they fail `check-no-hex`. Generate the shapes into `src/theme/` from `scripts/sync-brand.mjs`, the way the tokens are, so there is one source and no exception in the lint rule.
- **Fix the names.** The app prints the raw code ("GOOGLE", "WEBSITE"). Use the web's names, not in capitals:

| Code | Name | Code | Name |
|---|---|---|---|
| `meta` | Meta | `linkedin` | LinkedIn |
| `google` | Google Ads (Google Ads mark) | `website` | Organic |
| `youtube` | YouTube | `whatsapp` | WhatsApp direct |
| `tiktok` | TikTok | `csv` | CSV import |
| `snapchat` | Snapchat | | |

- In the filter sheet each source chip shows its mark (20 pt) and name. One source at a time, as today.

### Status pill
A rounded pill, 26 pt high, `ink` text, and a dot. Never colour alone.

| Status | Fill | Border | Dot |
|---|---|---|---|
| New | `raised` | none | blue |
| MQL | blue at 20% | blue | blue |
| SQL | violet at 25% | violet | violet |
| Not qualified | none | `danger` | `danger` |

The pill grows in height with the text size. Give the pill its own colours and **leave `statusColor` as it is**: the stage snapshot draws New next to MQL, and both would be blue.

**Done when**
- [ ] A lead shows the same source name, mark and status on web and in the app.
- [ ] Long names, no name, no campaign and no owner all look right, in one and in two columns (M9).
- [ ] Scrolling 1,000 leads stays smooth with the marks drawn.

---

## S5 · Overview

The app already has R13's panels. These are the differences from the web as it is now.

| Part | App today | Change to |
|---|---|---|
| Tile order | Waiting is third, first reply is last | Leads, New today, Median first reply, MQL rate, SQL rate, then Waiting (client only) |
| Tile labels | "Leads, 30 days", "Waiting for you" | "Leads (30 days)", "Waiting for review" |
| Tile look | Plain card | Small icon before the label, and a 3 pt top line in blue, violet, rose, taking turns |
| Waiting above 0 | Same colour as the rest | The number in `accent` |
| First reply of 0 minutes | "0 min" | "<1 min" |
| Leads per day | A line with no words on screen | One bar per day, titled "Leads per day", with "{total} leads in the last 30 days, about {n} a day." and "Best day: {day}, {n} leads" |
| Leads by source | Rows cannot be tapped | A tap opens Leads filtered by that source. More sources than the web shows fold into "Other ({n} sources)"; port `foldSources` from `web/src/components/reports/ranked-bars.tsx` |
| Time zone | Not shown | The client project's zone in a small chip, and "Updated {time}" |

Source marks, source names and status pills come from S4. Keep the two "Needs attention" counters: the web shows the same two numbers as pills.

"Waiting for you" on a lead card and above the client's list becomes "Waiting for review" too, so one thing has one name.

**Done when**
- [ ] Every number matches the web for the same client project, for staff and for a client user.
- [ ] A screen reader still gets the chart as a sentence, not bar by bar.

## S6 · Lead detail

- **Activity:** the app turns the raw event code into words ("Status changed"). Use the web's sentences: "Marked MQL by {name}", "Assigned to {name}", "Lead received from {source}", and the new "Marked as a lead from a WhatsApp chat". Port the rules from `web/src/components/leads/timeline.tsx` and the strings from `leads.timeline`. An unknown code reads "Updated".
- **WhatsApp state (staff):** a row in Contact with "No chat", "Replied" or "Awaiting reply", from `whatsappState`. The app already receives it.
- **Tasks:** the lead's own tasks, from `tasks` in the same response, each opening the existing task screen. Client users get them too (R16). Read only: adding and editing stay on the web.
- **Website leads with another channel:** when `utm_source` is not one of our sources, show that name with "Website form" under it, on the card too. Port `otherChannelOf` from `web/src/lib/leads/channel.ts`.
- "MQL means" and "SQL means" instead of "MQL" and "SQL" in the definitions.

**Done when**
- [ ] The same lead tells the same story, in the same words, on web and in the app.
- [ ] A client user sees the owner and tasks, but no notes, activity, WhatsApp state or R18 fields.

---

## S7 · Owners and tasks for client users

The rules are in [R16](R16-client-owners-and-b2b.md).

**Fix first.** The client lead row now also has `ownerId` and `ownerName`, the client leads page has `owners`, and the client lead detail has `owners`, `tasks` and `assignees`. The client shapes are strict, so an app built with the old contracts fails on the client's Leads screen as soon as it talks to the new api. **Release the updated app together with the api**, or client users on an old build lose Leads.

**App**
- Client users see a lead's owner and can change it, with the same `lead-assign` sheet staff use. The sheet shows nothing unless the view is `staff` today; let the client view in.
- Only the client project's active users can be chosen, by staff as well. The api sends them in `owners`.
- Client users get the **Tasks** tab. `tabsFor()` leaves it out for them today, and `role-tabs.test.ts` checks that.
- The app does not create tasks, so R16's rule about who a new task starts with needs no work here.

**Done when**
- [ ] A client user opens Leads, a lead and Tasks without an error.
- [ ] A client user can assign a lead to a colleague and complete a task.

## S8 · One client user in several client projects

The rules are in [R17](R17-client-in-many-projects.md).

**Today.** `canChoose` in `project-context.tsx` is false for every client user, so someone in two client projects only ever sees the first one and cannot reach the other.

**App**
- `canChoose` depends only on there being more than one option, not on the role. A client user with one project sees no chip, as today.
- The same project chip and picker sheet as staff. No new screen, no picker after sign-in and no combined view.
- Changing the project clears that project's filters, leads, chats and tasks from memory, and the number filter of S2.
- **A tapped notification** can belong to the project that is not open. Select its `projectId` first, then open the screen. This matters most for `new_message`, which opens the Inbox without a project today.
- If access to the open project is removed, the api answers 404: reload the options and open the first one left.

**Done when**
- [ ] A client user with two client projects can switch, and nothing from the other one stays on any tab.
- [ ] A notification about the other project opens the right chat list, lead or task.

## S9 · New lead fields, quick name edit, the person block

The rules are in [R18](R18-contact-cards-and-lead-fields.md).

| The web's cards at 360 px | Quick name edit in the lead |
|---|---|
| ![Person cards](../mobile/web-reference/contact-cards.png) | ![Quick name edit](../mobile/web-reference/lead-quick-name.png) |

### New fields (staff)
Lead detail shows **Services**, **Product** and **Appointment** after the campaign, from `services`, `product` and `appointmentAt`. Leave out an empty one, as the app does for the campaign. The appointment is in the **client project's** time zone, like the times in S3. Read only: filling them in stays on the web. The activity sentence for an edit names them, with the words in `leads.timeline.field`.

`assignLead` answers with the client row, which does not have these fields. `leadStore.patch` replaces the whole lead today, so make it merge, or they disappear from the screen after assigning.

### Quick name edit (staff)
**Api.** `PATCH /m/v1/leads/:id`, action `lead.update`, calling the same `updateLead` service. The phone's route accepts `projectId` and `name` only. The service writes the audit row. Add it to the parity and route-coverage tests.

**App**
- A pencil beside the name in the lead's detail header, 48 pt to touch. Not on `LeadCard`: the whole card opens the lead.
- It swaps the name for a text field in the same place and size, with only a thin line under it and no box, with the name selected, a tick and a cross. The keyboard's Done key saves. No sheet and no form.
- An empty name cannot be saved. An unchanged one closes the field without a call.
- If saving fails, the field stays open with what was typed. Offline, the pencil is disabled with a reason.
- The name belongs to the person, so it also changes on their other leads and their chat: refresh the Leads list and call `inboxStore.bump()`.

### The person block
The web now shows a person the same way everywhere they appear as a contact. Use it for the Contact card on lead detail:
- Initials in a circle at the start, then the phone and the email under each other, each with its icon, muted. The name is already in the header above, so it is not repeated.
- A missing phone or email is left out; with neither, "No phone or email".
- Tapping the phone still calls and the email still opens mail.
- One border around the card, no boxes inside boxes. Lead lines inside it, if ever needed, are a `hover` fill without a border: source mark and name, age, status pill.

**Done when**
- [ ] Staff see the three fields when filled, with the same appointment time as the web. A client user never does.
- [ ] A changed name shows in the header, the Leads list and the chat without a manual refresh.
- [ ] A client user has no pencil, and the route answers 403.

---

## Checked, nothing to do

These web changes from 21 to 26 December were compared with the app and need no work here:

| Web change | Why |
|---|---|
| Replying, 24-hour window, retry (R8) | Built in the app. Only the delivery icons change, in S3 |
| Composer with Send in the bar (R15) | The app's composer already works this way |
| Receiving photos (R7) | Built |
| Videos, voice notes and documents (R15) | The app shows a file row and "Open it on the web portal.", as decided in M0 decision 8 |
| Sending a file (R15) | Left out by M0 decision 7 |
| Larger touch targets for buttons (R12) | The app already uses 48 |
| "Coming soon." on connector cards that have no access yet | The integrations hub is web only |
| Reports (R14), CSV and Excel import (F7), WhatsApp number cards (R7), Settings (R12) | Web only, by M0 |

## Wording

Take new strings from `web/messages/en/inbox.json` and `web/messages/en/common.json`, and keep the keys parallel. New ones in the app: "Mark as lead", "Marked as a lead.", "Couldn't mark this chat as a lead. Try again.", "All numbers", "WhatsApp numbers", "Choose a number", "To {number}", "You: {preview}", "Importing chats from {number}", "Fix it on the web portal." (app only). For S5 and S6 the source files are `reports.json` (`overview`) and `leads.json` (`timeline`, `drawer`).

## Rules that still apply

- Colours from the theme only, dark theme only, one Spectrum primary per screen, `start` and `end` instead of left and right.
- Touch targets of 48. A screen reader label for every new control and mark.
- Nothing about a chat or lead is written to disk or logs.
- Tell Alex before merging the new `/m/v1` routes: one touches the `whatsapp` module.

## Stays on the web

**Changed 2026-12-27:** most of these now have their own specs, see [M13](M13-mobile-menu-and-shared-rules.md). They are still not part of M10.

These changed on the web too, but M0 keeps them out of the app: Contacts, the full lead edit form, deleting a contact (R18), the B2B/B2C client type (R16), inviting a client user who already has an account (R17), the pipeline board, Settings, deleting a client user, resending an invite, the Team page, and deleting a lead or a chat.

An invite email opens the web page, as today. Resending an invite makes the older link stop working, so an "invalid link" report from a new user may only mean they opened the older email.

## Tests

- **Api:** the new chat route for staff, a client user, another client's chat (404) and a second call (same lead). The name route for staff, a client user (403) and a lead of another client (404).
- **Unit:** `personColor` and `initials` give the same results as web for the same input; the "You:" rule; source names for every code; day grouping across midnight in the project's time zone; the activity sentence for every event kind; `foldSources`.
- **On a real phone:** sign in as a client user with two client projects and switch between them on every tab; change a lead's name; mark a new chat as a lead, filter by number, reply, open the lead. Attach before and after screenshots of the Overview, the Inbox, a chat, the Leads list and a lead.
- `pnpm verify` and `pnpm bundle` pass in `app/`.

## Questions for Vansh

1. **Should staff be able to delete a lead or a chat in the app?** The web now allows both. This spec leaves them out, as M0 decided.
2. **Should the app keep "Stage snapshot" on the Overview?** R13 describes it, but the web's Overview does not show it. This spec keeps it, because it works well on a phone.
3. **Should the app get a pipeline view?** Answered 2026-12-27: yes, see [M14](M14-mobile-pipeline.md). Not part of M10.
4. **Should staff get a Contacts screen in the app?** Answered 2026-12-27: yes, see [M15](M15-mobile-contacts.md). The web's new company and person cards (R18) live there, and the app has no Contacts screen. Not part of M10; the person block in S9 is made to be reused for it.
