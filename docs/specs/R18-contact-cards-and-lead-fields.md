# R18 · Contact cards, lead fields and deleting a contact

Owner: John (contacts, leads) · full stack (web + api + db + tests) · Release: none · Tracker: none (do not invent an id)

**Requested on 2026-12-26.** Status: built.

## Goal

A company's profile showed its people and their leads as two separate lists. It now shows one card per person with everything together, and the lead can be edited there.

## S1 · Three new fields on a lead

Services, product and appointment time. Blank until staff fill them in through the edit form that already exists. They belong to the lead, not the contact, so two leads of one person can differ.

- Columns `leads.services`, `leads.product`, `leads.appointment_at` (migration 0029, all nullable).
- The appointment is typed and shown in the client project's time zone and stored in UTC. A date without a time is refused.
- Shown in the lead drawer (a dash when empty) and on the contact card when filled.
- Staff only: a client user's lead row is a strict list and does not carry them. They are not in the CSV export.
- The timeline says which fields changed and by whom. The audit row names the fields, never the values.

**Done when**
- [x] The fields start blank, save, clear, and saving the same values again changes nothing.
- [x] Another lead of the same person is not touched.
- [x] A client user's response does not contain them.

## S2 · One card per person

Used for a company's people and for a person on their own.

- Name, phone and email, then each lead with its source logo and name, status, campaign and age.
- Clicking a lead opens it in Leads.
- The edit icon sits beside the name when the person has one lead, and on each lead when they have several.
- The form opens inside the card, one at a time. Leaving with unsaved text asks first.
- A profile holds the newest 200 leads; a card says when a person has older ones.

**Done when**
- [x] Every lead is on the card of the person it belongs to.
- [x] Edit works from the card and the new values show without reopening it.

## S3 · Deleting a contact

Deleting existed, but only at the bottom of the profile. There is now a delete icon on every person's card and on each person's row in the Contacts list, with the same confirmation. It removes the contact with their leads, notes, tasks and chats.

A company row has no delete icon: people are deleted one at a time from its profile.

## S4 · Quick name edit in Leads, calmer cards

**Requested on 2026-12-26**, after S1 to S3 went live.

- Staff see a pencil beside the name at the top of the lead drawer (not in the table). The heading itself becomes editable, with only a thin line under it: Enter or the tick saves, Esc or the cross cancels. No box and no form; the other fields stay in the full form.
- The name belongs to the contact, so it changes on that person's other leads too. An empty name is not saved here.
- A contact card has the person's initials, one border instead of two, and each lead as one line: source, age, status. A phone or email that is missing is left out.

## Release note

Additive. The api applies migration 0029 before it starts.
