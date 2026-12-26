# M11 · Support tickets in the mobile app

Owner: M (mobile) · Branch: `app-changes` · Parents: [M0](M0-mobile-app.md), [M0d](M0d-mobile-design.md) · Web and api spec: [R19](R19-support-tickets.md) · Tracker: none (do not invent an id)

**Requested on 2026-12-26.** Status: built on `app-changes` on 2026-12-26 on top of R19 from `master` (S1 routes and push titles, S2 client screens, S3 staff screens); nothing run on a device. The push migration of `app-changes` was renumbered to 0031 when R19's 0030 arrived.

## Goal

A client user can raise a support ticket from the phone and follow its status. The super admin and managers can see every ticket and mark it. The rules, statuses and words are those of R19; this spec covers only what is different on a phone.

## Before you start

1. R19 S1 to S3 are on `master`.
2. Merge `origin/master` into `app-changes` and run `node scripts/sync-contracts.mjs`. Expect these from earlier specs:
   - `app-changes` has its own migration `0027`. Regenerate it with the next free number after R19's.
   - The app's strict client lead row must accept R16's owner fields.
   - A client user can be in several projects (R17) and now has tasks (R16). The app's tab rule still hides Tasks from clients; that is not part of this spec.
3. Build S1, then S2, then S3.

| # | What | Api work |
|---|---|---|
| S1 | Phone routes and push | Four `/m/v1` routes, two push titles |
| S2 | Raise a ticket and see your tickets (client) | None |
| S3 | See all tickets and mark them (staff) | None |

No new packages and no migration of its own.

## S1 · Phone routes and push

**Routes.** Phone twins that call the same `tickets` services, with the same actions, schemas and `audit` declaration as the web routes. Add them to the parity and route-coverage tests.

- `GET /m/v1/tickets`
- `GET /m/v1/tickets/:id?projectId=`
- `POST /m/v1/tickets`
- `POST /m/v1/tickets/:id/status`

**Push.** The existing `push.dispatch` job already sends every bell row, so only the text and the tap are new:

| Kind | Title | To |
|---|---|---|
| `ticket_new` | New support ticket | Managers and the super admin |
| `ticket_status` | Your support ticket was updated | The client user who raised it |

- The payload stays the kind and ids. Never the subject, message, client project name or new status.
- `routeForPush`: both kinds open `/support/[id]` with the ticket's `projectId`. With a missing or bad id they open the Overview, as today.
- Pause and quiet hours apply as for every other push.
- An app version without M11 shows the push and opens the Overview on a tap.

**Done when**
- [ ] The parity test passes for the four routes, and a client user gets 404 for another client's ticket.
- [ ] A tap opens the right ticket when the app is closed, in the background or open, also when another client project is selected.
- [ ] A test proves the payload has no ticket text.

## S2 · Raise a ticket and see your tickets

**Where:** a **Support** button on the Account screen (`more.tsx`), above Notifications. It is not a tab: the tab bar is for daily work.

**`/support` · the list** (pushed screen, system header "Support")
- Chips: **All**, **Open**, **In progress**, **Resolved**, with counts. Opens on All. The chips scroll sideways when they do not fit.
- The project chip appears only for a person in several client projects.
- Card, top to bottom: subject (up to two lines), status pill, then "{name} · {time ago}". The whole card opens the ticket.
- Virtualised list, 20 at a time as you scroll, pull to refresh.
- **New ticket** is the one primary button, fixed at the bottom above the safe area.
- Loading, error with retry, offline and empty states use the existing components and R19's words.

**`/support/new` · the form** (pushed screen, not a sheet: a long message and the keyboard need the full height)
- Subject (one line, 120) and Message (multiline, 4,000). Errors sit under the field. The message field scrolls and **Send ticket** stays visible above the keyboard.
- One `clientRequestId` per opened form, kept when sending is tried again, so a weak connection never makes two tickets.
- On success: back to the list with the new ticket first, and the toast "Ticket sent".
- On failure or offline: stay on the form with the text kept and a notice. Never send later on its own.
- Going back with text typed asks "Discard this ticket?" (Keep writing, Discard). This includes the iOS swipe and Android Back.
- The text is never saved on the phone (M0 decision 5). Closing the app loses it.

**`/support/[id]` · the ticket** (pushed screen)
- Subject, status pill, who raised it and when, when the status last changed, and the full message. The message can be selected and copied.
- A 404 shows "This ticket is not available" with a Back button.

**Status pill:** the shape of M10 S4, 26 pt high and growing with the text size. Open = outline, In progress = blue dot, Resolved = check icon. Always with the word.

**Done when**
- [ ] A client user raises a ticket on the phone and it appears on the web, and the other way round.
- [ ] Turning the network off while sending keeps the text, and trying again makes one ticket.
- [ ] The Send button is reachable with the keyboard open on the smallest supported phone and at the largest text size.
- [ ] A client user sees no way to change a status and no staff name.

## S3 · See all tickets and mark them

**Where:** the same Account button, named **Support tickets** for staff.

- The list shows tickets of **every client project** and does not follow the project chosen elsewhere in the app. Each card also shows the client project name. It opens on **Open**.
- There is no New ticket button. The project filter stays on the web in this version.
- The ticket screen shows the client project name and "Changed by {name}, {time}".
- **Change status** is the one primary button. It opens a bottom sheet with the three statuses and the current one ticked. A tap saves, closes the sheet and shows the toast "Marked as resolved" (or the other status). If it fails, the sheet stays open with a notice and the status does not change.
- Back on the list, the ticket has moved to the right chip and the counts are new.

**Done when**
- [ ] A manager and the super admin see tickets of several client projects in one list, and can mark each one.
- [ ] A status changed on the web shows after pull to refresh, and the other way round.
- [ ] Opening a ticket from a push does not change the client project selected in the app.

## Rules that still apply

- Calls go through `endpoints.ts` with the shared contracts. Nothing is stored on the device. Lists are cleared on sign-out.
- No ticket text in logs, crash reports or push.
- Strings in `app/messages/en/support.json`, words identical to the web's `tickets.json`. English only.
- `start` and `end` styles only, colours from the theme, touch targets at the app's minimum size, screen reader labels on cards ("{subject}, {status}, {time ago}") and on the selected chip.
- On tablets and open foldables the sheet is a centred dialog and the content keeps the reading width (M9).

## If replies are approved (R19 S4)

The ticket screen shows the replies and a composer like the one in a chat, with one more route, `POST /m/v1/tickets/:id/replies`, and one more push kind, `ticket_reply`. Until R19 S4 is approved, leave no empty space or disabled button for it.

## Tests

- Api: parity, isolation with a client in two projects, push titles and payload.
- App unit: `routeForPush` for both kinds and bad ids, form limits, one request id across retries, button label per role.
- Maestro: a client raises a ticket; a manager marks it Resolved.
- `pnpm verify` and `pnpm bundle` pass in `app/`.
- By hand on one iPhone and one Android phone: keyboard, Back with text typed, offline, largest text size. A real push needs a build with credentials (M4).

## Release notes

- Deploy the api with S1 before the app version that needs it.
- Update M0's "In / out of v1" list with the build. Check whether the store privacy answers need the free text a client user types.

## Out of scope

Everything out of scope in R19, plus a Support tab, an unread badge, the project filter, saved drafts, sending when the connection returns, and raising a ticket from the sign-in screen.
