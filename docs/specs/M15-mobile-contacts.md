# M15 · Contacts in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [F4b](F4b-leads-ui.md), [R16](R16-client-owners-and-b2b.md), [R18](R18-contact-cards-and-lead-fields.md) · Tracker: none

**Requested on 2026-12-27.** Status: S1 to S4 built on `app-changes` on 2026-12-27; not run on a device. This answers question 4 of M10.

## Goal

Staff find a person or a company, call or email them, and see all their leads, chats and notes in one place.

**Who:** super admin and managers (`contact.read`, `contact.delete`). A client user has no Contacts row, and the api answers 403.

## S1 · Phone routes

| Route | Action | Notes |
|---|---|---|
| `GET /m/v1/contacts` | `contact.read` | `contactsQuery`: search, latest status, sort, `page`, `limit` (10, 20, 50 or 100) |
| `GET /m/v1/contacts/:id` | `contact.read` | `contactProfile` |
| `DELETE /m/v1/contacts/:id` | `contact.delete` | One audit row |

Declare them exactly as the web routes in `api/src/modules/contacts/routes.ts`.

**Done when**
- [x] Parity and coverage tests pass. A client user gets 403, and a contact of another client project gets 404.

## S2 · The list

- **Where:** Menu, Workspace, **Contacts**. A pushed screen, `/contacts`.
- Search field "Search name, phone, email". It waits for a short pause in typing, and an older answer never replaces a newer one.
- **Filter and sort** sheet: latest status; sort by name, number of leads or last activity.
- Card: initials in the person's colour (M10), name, phone and email under each other, then "{n} leads", the latest status pill and the last activity.
- With no name, show the phone. With no phone either, "Unnamed contact".
- **A company** (client type B2B): the card shows the domain and "{n} people".
- 20 at a time as the person scrolls. The api pages by number, so drop a contact that is already in the list: rows shift when new ones arrive.
- Pull to refresh. "No contacts yet" and "No contacts match".

**Done when**
- [ ] The same search and filter gives the same people as the web.
- [ ] Scrolling through 1,000 contacts is smooth and shows nobody twice.

## S3 · The profile

A pushed screen, `/contact/[id]`. Reuse the person block of M10 S9.

1. **Person:** initials, name, phone and email. Tapping the phone calls, tapping the email opens mail. "No phone or email" when both are missing.
2. **Leads ({n}):** source, age, campaign, services, product, appointment and status. A tap opens the lead.
3. **Chats:** "{n} messages on {number}", or "No chats yet." This is text only: the api does not send a chat id here.
4. **Internal notes:** author, time, text. Read only.
5. **Status changes:** "Marked {to} by {name}", with the reason if there is one.

- For a company, section 1 is **People ({n})**: one block per person with their own leads. The other sections are for the whole company.
- When the api leaves out older leads, say "{n} older leads are in Leads."
- Times are in the client project's time zone.

**Done when**
- [ ] A person and a company with three people show the same facts as the web.
- [ ] Going back returns to the same place in the list.

## S4 · Delete a contact

- A **Delete** button at the end of the person's block. For a company it deletes one person, never the company.
- The confirm sheet uses the web's text: "{name} and all their leads, notes, tasks and WhatsApp chats will be deleted. Conversions already sent to Meta or Google are not recalled. This cannot be undone."
- Then back to the list with "Contact deleted.", and Leads, Inbox, Tasks and Pipeline reload. For a company, stay on the profile while someone is left.
- If the person is already gone: "That contact is no longer available."

**Done when**
- [ ] After deleting, no tab still shows the person's lead, chat or task.
- [ ] Deleting one person of a company leaves the others.

## Tests

- Unit: name fallback, duplicate rows across pages, late search answers, company and person layouts.
- Maestro: search, open a contact, open a lead from it, go back.
- By hand: call and email on both phones; long names and emails at the largest text size.

## Out of scope

Creating or merging contacts, saving to the phone's address book, reading the phone's contacts, editing a lead from the profile (open the lead instead), and a link from a lead to its contact (a lead does not carry the contact's id today).
