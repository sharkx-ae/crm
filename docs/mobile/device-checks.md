# YAN CRM app: what still needs a real phone

One running list for M13 to M19. Everything here is built and passes its automatic tests, but nobody has tried it on a phone. Tick a line only after doing it, and write the phone and the date behind it. When a line also stands under "Done when" in its spec, tick it there too.

Use a test client project, never a real client's data. M16, M18 and M20 have their own checks: Dev B adds them here.

**Phones:** one iPhone and one Android phone, plus the smallest supported size (iPhone SE, or an Android phone 360 wide).

## On every screen (M13 S2)

- [ ] It reads well at the normal and at the largest text size, and nothing is cut.
- [ ] A screen reader (VoiceOver, TalkBack) reads each row once, with its state, and reaches every button.
- [ ] Android Back, the iPhone swipe and the header arrow all go back to the same place.
- [ ] With no network: the offline banner shows, and saving is not possible.
- [ ] Forms and sheets stay usable with the keyboard open on the smallest phone.
- [ ] Turning the phone, or opening a foldable, loses nothing that was typed.

## M13 · Menu

- [ ] A client user, a manager and the super admin each see exactly their rows.
- [ ] Changing the client project in the Menu changes it on every tab and screen. (Seen in a browser build.)

## M14 · Pipeline

- [ ] Stages, totals and cards match the web for the same filters.
- [ ] A stage with 200 leads scrolls smoothly and says how many are not shown.
- [ ] A stage name of 40 characters does not break the chips at the largest text size.
- [ ] Swiping changes the stage and does not get in the way of the iPhone back swipe.
- [ ] A move in the app shows on the web board and in the lead's activity, and the other way round after a refresh.
- [ ] A move with the network switched off puts the card and both totals back. (Seen in a browser build with invented data.)
- [ ] With a screen reader, a lead can be moved and the result is heard.
- [ ] A pipeline with 20 stages, and one with a single stage.

## M15 · Contacts

- [ ] The same search and filter gives the same people as the web.
- [ ] Scrolling through 1,000 contacts is smooth and shows nobody twice.
- [ ] A person, and a company with three people, show the same facts as the web.
- [ ] Going back returns to the same place in the list.
- [ ] Call and Email open the phone's own apps, on both phones.
- [ ] After deleting a person, no tab still shows their lead, chat or task.
- [ ] Deleting one person of a company leaves the others.

## M19 S1 · Client projects

- [ ] Tiles and cards match the web, for a manager and for the super admin.
- [ ] Creating a test client project works with and without a first user's email, and the email arrives.
- [ ] On a weak connection, creating never makes the same client project twice. (Seen in a browser build with a lost answer.)
- [ ] A client project's icon shows when it is a PNG, JPEG, GIF or WebP, and the initials show otherwise.
- [ ] Opening one from the list changes every tab to it.
- [ ] Leaving the form with something typed asks first: header arrow, iPhone swipe and Android Back. (Seen in a browser build for the header arrow.)
- [ ] Closing the edit form, the new form or the contact delete sheet while it saves, on a slow connection: the screen under it stays open, and a failure is still told. (Seen in a browser build.)

## Maestro flows: written, not run

`menu-client`, `menu-staff`, `contacts`, `pipeline`, `clients` in `app/.maestro/`.
