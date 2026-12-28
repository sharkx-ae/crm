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

## M16 · Integrations and connections (Dev B)

- [ ] The connector list and one connector match the web for the same client project (status, account, last lead).
- [ ] Disconnect asks first, names the client project, and the card changes after it. Use a test client project only.
- [ ] Connections (staff): a row of a client project made after sign-in opens that project's connector, not the old one.
- [ ] Website form: the script copies and shares on both phones; a form on a test site using it delivers a lead; a new key asks first.
- [ ] WhatsApp on a computer: the link or text shared from the phone opens on a computer.
- [ ] Connections: two quick taps on two rows open only the last one; leaving Connections while a row is opening opens nothing; a client project made after sign-in opens its own connectors (Disconnect names it).
- [ ] A tapped notification that starts the app (killed, then tapped) opens its lead, task, chat list or connectors, not Overview.
- [ ] Sign out and sign in as another person while a request is slow (weak network): nothing of the first person shows, and no "session ended" message appears for the second.
- [ ] A call whose answer stops half way ends with a retry after the time limit, and does not load for ever.
- [ ] Closing a sheet (swipe or Back) while it saves leaves the screen under it open, and a failure after that is told with an alert.
- [ ] "Try again" on the start error shows the start screen, not the sign-in form, while the old session is checked.
- [ ] A task that cannot be finished shows an error with the alert icon, not the check.
- [ ] New ticket: with text typed, the header Back, the iPhone swipe and Android Back each ask before the text is lost.
- [ ] A failed refresh (pull down with the network off) keeps the list on screen and shows an error toast, not an empty or error screen.
- [ ] An open chat shows a new customer message within about 10 s without leaving, and marks it read; it stops looking when the app is in the background or another screen is in front.
- [ ] A tap on a number or a source in Overview opens Leads with only that filter, even after a search, owner or dates were set on Leads.
- [ ] Leads search: typing "anna " keeps the space, and a second word can be typed; Clear empties the box.
- [ ] Website form: with a changed address, the header Back, the iPhone swipe and Android Back each ask before leaving; Save stays in view with the keyboard open.
- [ ] Field mappings: going back while "Save" is running does not send an empty mapping.
- [ ] M16 S3 (account, forms, fields): nothing is built for it to open yet. Check it when its button and routes exist.

## M18 · Reports, export and import (Dev B)

- [ ] Reports: the numbers equal the web's for the same range and filters; 90 days is smooth on a mid-range Android.
- [ ] Reports: switching the client project while an answer is slow shows nothing of the old project, in the filter list or in the exported file.
- [ ] Export of the leads and of the report: the share sheet opens on both phones, and the file reaches Mail, WhatsApp and Files.
- [ ] After sharing, cancelling, a failure and a force-close, no export file is left on the phone. On Android the file is removed when the app is back in front, or after 5 minutes: check the timing.
- [ ] Two exported files equal the web's for the same filters, with a name that starts with = and one in Arabic.
- [ ] Import: the system picker opens a CSV and an Excel file on both phones; the result equals the web's for the same files.
- [ ] Import: a 5 MB file on a slow connection; a file over 5 MB is refused before it is sent.
- [ ] Import: losing the network right after Start does not import twice, and the screen says what happened.
- [ ] Import: the picker's copy of the file is gone from the phone afterwards.
- [ ] Import: kill the app during the upload, open it again: the picker's copy of the file is gone (Android cache and the iPhone's own copy; the iPhone one may stay: check and report).
- [ ] Import: tap Start with the network off: the screen says it does not know yet if the import started and asks you to stay; once back online it shows the real state.
- [ ] Import: change the client project (a tapped notification) while the file is on screen: the screen starts afresh, with no old file or result.
- [ ] Import: the check before Start shows the client project, the file name and each column's target, at 390 and 360 wide and at 200% text; the result shows tiles and the skipped rows.
- [ ] Import: an .ods file can be chosen in the picker on both phones.
- [ ] Import: a 4 MB file on a very slow connection ends with the "too long to send on this connection" message, not "check your connection". Try it behind the real host too.
- [ ] Import: with a screen reader, a refused file, a failed import and the finished result are read out when they appear.
- [ ] Layout of Reports, Export, Import, the connector screens and the website form at 390 and 360 wide and at 200% text, beside the mockups.

## M23 Low findings (Dev B)

- [ ] Chat: send a photo, then a document: after sending, no copy of either is left in the app's cache; take a picked file off with the X and the same.
- [ ] Sending a video from the library still works with no camera, microphone or Face ID question, on both phones (M23-47). A fresh install asks for the photo library only.
- [ ] Chat: a failed send, then a corrected text: the customer gets the corrected text, not the first one (M23-45).
- [ ] Sign-out with a message on screen: the message is gone before the sign-in page shows (M23-15).
- [ ] The disconnect, delete and new-key sheets show Cancel first and the red button second (M23-27); the number's name and last digits appear in the title of the first two after a moment, with no name in the address (M23-13).
- [ ] Layout at 390 wide and at 200% text: the time under a chat bubble, a long client project name in the chip, the health pill in a connector card and the chat title in the header all stay inside their boxes (M23-34).
- [ ] Connections: a row is headed by the client project with the connector under it; opening a row of another client project keeps the tab and filters (M23-32).
- [ ] A broken Meta or Google connection says that signing in again is done on the web (M23-33).
- [ ] The website form opened, then a tapped notification of another client project: the form starts afresh and does not save one project's addresses to the other (M23-20).
- [ ] The Go key pressed twice on the sign-in page sends one request (M23-26).
- [ ] Lead sheets (Mark, Assign) opened from a chat or a link load the lead and show it (M23-29).

## Maestro flows: written, not run

`menu-client`, `menu-staff`, `contacts`, `pipeline`, `clients` in `app/.maestro/`.
