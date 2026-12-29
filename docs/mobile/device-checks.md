# YAN CRM app: what still needs a real phone

One running list for M13 to M19, M22 and M24. Everything here is built and passes its automatic tests, but nobody has tried it on a phone. Tick a line only after doing it, and write the phone and the date behind it. When a line also stands under "Done when" in its spec, tick it there too.

Use a test client project, never a real client's data.

**Phones:** one iPhone and one Android phone, plus the smallest supported size (iPhone SE, or an Android phone 360 wide).

## On every screen (M13 S2)

- [ ] It reads well at the normal and at the largest text size, and nothing is cut.
- [ ] A screen reader (VoiceOver, TalkBack) reads each row once, with its state, and reaches every button.
- [ ] Android Back, the iPhone swipe and the header arrow all go back to the same place.
- [ ] With no network: the offline banner shows, and saving is not possible.
- [ ] Forms and sheets stay usable with the keyboard open on the smallest phone.
- [ ] Turning the phone, or opening a foldable, loses nothing that was typed.

## M24 S1, S2 · Light and dark, text and spacing

The automatic tests cover the stored theme, the contrast of both themes, the sizes and that no style sets capitals. The screens were drawn in a browser only, never on a phone. The switch for the Dark lines is in Menu, Settings (M24 S4).

- [ ] A first start is Light: splash, sign-in, then every screen. Status bar icons can be read, on iPhone and on Android.
- [ ] Every tab (Overview, Leads, Inbox, Tasks) and every Menu screen reads well in Light and in Dark.
- [ ] The chosen theme is still there after closing the app, and after signing out and in again.
- [ ] Android with three navigation buttons, in a new app build: the buttons can be seen in Light and in Dark, change at once with the theme, and stay right after a sheet, the keyboard and closing the app.
- [ ] The native pieces follow the theme: keyboard, switches, date and time pickers, alerts and the share sheet.
- [ ] 200% text on every tab, in both themes, at 390 and 360 wide: titles, names, statuses, numbers and buttons are complete; nothing overlaps.
- [ ] 200% text: the header of a Workspace screen with a long client project name (the name under the title may end in an ellipsis) and the chat header.
- [ ] Right-to-left: cards, hairlines (they start where the words start), the trend charts and the switches.
- [ ] The three-dot menu of a client project, a user and a pipeline stage is easy to see and to tap.

## M24 S5 · Sheets as tall as their content

The sizing rule is covered by automatic tests and was checked against the source of the screens library (react-native-screens 4.31). How the system really draws, moves and resizes a sheet was not seen on any phone. Try each on an Android phone, on an iPhone (or write "iPhone not tested") and on the smallest phone, at normal and 200% text.

- [ ] Each sheet is as tall as its content, never more than about 90%, with no gap above the buttons and none under the last one: forgot password; contact, lead, pipeline, report, audit and connections filters; report sort and dates; move to stage; mark lead; assign; note; export; connect WhatsApp on a computer; field target; disconnect; delete number; new form key; opening time; time zone; project picker; inbox numbers; ticket status; sign out; delete contact; client project, user and stage menus; invite or delete confirmations; add or rename and delete stage.
- [ ] A sheet longer than the screen (connections filters, report filters with many campaigns): only the middle scrolls, title and buttons stay, and dragging down inside the list scrolls it and does not close the sheet (Android).
- [ ] Time zone, a long project picker and report filters with a campaign search open at about 90% and do not change size while searching.
- [ ] Keyboard, on the smallest phone: Note, add stage and report dates (short: the whole sheet moves up, with no large gap between the button and the keyboard); report, pipeline and audit filters and time zone (tall: the field being typed in and the button stay visible).
- [ ] Mark lead and Note: a sheet that loads first grows into its content without a jump under the finger.
- [ ] iPhone: the space under the last button is the home indicator plus a little, not twice as much.
- [ ] A sheet opened by a link without permission (for example the note sheet as a client user) shows the not-found text, not an empty dimmed screen.
- [ ] A tablet, and a foldable opened with a sheet up: the sheet is a centred dialog and keeps what was typed.

## M24 S6 · WhatsApp number card and connector heads

- [ ] WhatsApp at 360 wide, both themes: a broken, a needs-attention, a connected and a not-connected number each fit; the pill is at the end of the name's line; the number is grouped (+971 50 000 0200) and buttons are complete.
- [ ] Right-to-left: the number still reads left to right, with the + first.
- [ ] A number with no label: the number is the name and is not written twice.
- [ ] 200% text: the pill goes under the name, Disconnect and Delete stand under each other.
- [ ] As a client user: no Delete anywhere on the screen.
- [ ] Integrations, one connector and Connections at 360 wide: long names beside "Needs attention" wrap by words and stay readable; the arrow sits at the end of the second line.

## M24 S3 · Stat cards and Leads by source

The titles were measured with the app's own font and the cards drawn in tests and in the mockup, not on a phone.

- [ ] 360 wide, normal text: the five stat cards and the start of Needs attention are on screen without scrolling.
- [ ] 360 wide, normal text: no stat card title takes two lines, on Overview, Reports and after an import.
- [ ] An odd last card takes the whole row, title at the start and number at the end.
- [ ] TalkBack and VoiceOver: each stat card is one stop and says its full name and number ("Median first reply: 22 minutes"); in Reports also the change with its direction. A Needs attention card is said to be a button and opens.
- [ ] 200% text: one card per row, nothing cut; in Leads by source the SQL rate stands on its own line.
- [ ] Leads by source: logo, name, bar and numbers line up, and a tap on a source opens those leads.
- [ ] Client projects starts with the search.

## M24 S4 · Settings, menu button, icons

- [ ] A client user opens Menu, Settings: Theme, Time zone and Last updated, none of the project rows. No "Client users" in their Menu; staff have it under Integrations. One tap on Dark changes the whole app; it is still dark after closing the app.
- [ ] A client user's link to `yancrm://settings/users` shows "not found".
- [ ] Staff: Time zone opens Business hours. With no client project, Settings is still in the Menu, without the time zone.
- [ ] Open Overview, then Settings: Last updated has a time in the client project's zone. After sign-out and sign-in it says "Not yet".
- [ ] Overview and Reports have no time zone line. Pull to refresh in airplane mode keeps the numbers and says they are old.
- [ ] TalkBack and VoiceOver: the two theme choices say which one is selected.
- [ ] Top right on every tab is the three-line button; it says "Open menu". The Menu, the tabs and Settings look like the web's icons.

## M24 S8 · Edit and delete a lead

**Before the phone test:** the api from branch `app-changes` (with M24) must be deployed. An older api has no delete route, so Delete only says that it failed, and it takes no edit other than the name.

- [ ] Edit lead with the keyboard up, iPhone and Android: every field can be reached and typed in, Save stays above the keyboard, and after a refused save the field with the error is on screen.
- [ ] Phone and email open their own keyboards and read from left to right, also with the app in right-to-left.
- [ ] Change something and leave with the header Back, the iPhone swipe and Android Back: each asks first. With nothing changed, none asks.
- [ ] Appointment: choose a day and a time on the wheels, save, and the web shows the same clock time (client project in another zone than the phone). Clear and save empties it on the web.
- [ ] Each of the seven fields changed on the phone shows the same on the web, with one audit row and one line in the activity. A number another contact has is refused under Phone.
- [ ] Delete from the lead page: the sheet shows Cancel and the red button (light: Ember border and icon, Indigo label), the page closes, and the lead is gone from Leads, Pipeline, Contacts, Overview, Tasks and the chat's lead row. The contact and chat are still on the web.
- [ ] Edit from a contact profile with one lead and with several. Delete a person's only lead from there: the profile closes.
- [ ] Aeroplane mode in the middle of a save and of a delete: nothing is sent twice, and the screen says what happened.
- [ ] Signed in as a client user: no menu on the lead page.
- [ ] 200 % text and a screen reader on Edit lead, the appointment sheets and the delete sheet.

## M13 · Menu

- [ ] A client user, a manager and the super admin each see exactly their rows.
- [ ] Changing the client project in the Menu changes it on every tab and screen. (Seen in a browser build.)
- [ ] Type in Invite a client user, or in any form, while the connection is slow: the text stays when the project list is read again.
- [ ] Take the last client project away from a client user with the app open: every tab says there is none, and nothing old is left.
- [ ] Two fast taps on Save, New key, Disconnect, Cancel, and on a project in the picker: one result, one screen closed.
- [ ] The setup steps, Website form and Import show the client project under the title, also at the largest text.
- [ ] On a tablet: type a note, tap outside the dialog, choose Stay, tap outside again: it asks again.
- [ ] Add a note to a lead: type, then swipe down or press Android Back: it asks first, and Stay keeps the text.

## M14 · Pipeline

- [ ] Stages, totals and cards match the web for the same filters.
- [ ] A stage with 200 leads scrolls smoothly and says how many are not shown.
- [ ] A stage name of 40 characters does not break the chips at the largest text size.
- [ ] Swiping changes the stage and does not get in the way of the iPhone back swipe.
- [ ] A move in the app shows on the web board and in the lead's activity, and the other way round after a refresh.
- [ ] A move with the network switched off puts the card and both totals back. (Seen in a browser build with invented data.)
- [ ] With a screen reader, a lead can be moved and the result is heard.
- [ ] A pipeline with 20 stages, and one with a single stage.
- [ ] Move one lead twice within a second on a slow connection: after a refresh it is in the second stage, on the web too.
- [ ] Flight mode just after tapping a stage: it says the lead may have been moved; online again, the stage is right after a refresh.
- [ ] A stage with more than 50 leads: move three out; new cards fill the list and the total stays right.
- [ ] VoiceOver and TalkBack: the result of a move is read aloud, and the chips say the stage and its total.

## M15 · Contacts

- [ ] The same search and filter gives the same people as the web.
- [ ] Scrolling through 1,000 contacts is smooth and shows nobody twice.
- [ ] A person, and a company with three people, show the same facts as the web.
- [ ] Going back returns to the same place in the list.
- [ ] Call and Email open the phone's own apps, on both phones.
- [ ] After deleting a person, no tab still shows their lead, chat or task.
- [ ] Deleting one person of a company leaves the others.
- [ ] Network off just after tapping Delete, then Cancel: once online, the person does not stay on the profile.
- [ ] Delete a person with a card in Pipeline, then open Pipeline on a slow connection: the card never shows.
- [ ] Tap a phone number on a tablet without a phone app: a message appears.
- [ ] Delete a contact with an Arabic name: the sentence reads normally.

## M17 · Client project settings

Client users:
- [ ] Invite a new person: the email arrives and the link works. Invite someone who already has an account: the app says they now have access.
- [ ] Resend an invite: the old link no longer works.
- [ ] Disable a signed-in client user: their app and web sign out. Enable: they can sign in again.
- [ ] Remove a person who has two client projects from one: the other still works for them.
- [ ] Delete a client user who owns a lead and a task: Leads and Tasks show them as unassigned without a manual refresh.
- [ ] Close a person's sheet by swipe, Cancel and Android Back: "This person is no longer in the list." does not flash.
- [ ] Airplane mode just after tapping Disable, back online, tap again: the app says the status has already changed, and the list is right.

Lead qualification, client type, business hours, website:
- [ ] A new reason for "Not qualified" shows in the Mark sheet of a lead, with the keyboard open while typing it.
- [ ] Business hours: the time wheel opens on the saved time (also 23:59), at the normal and largest text size, on both phones.
- [ ] Time zones: search is quick; "Kolkata" and "Kyiv" are found and can be saved, on both phones.
- [ ] A double tap on "Set 09:00" or on a time zone closes only that sheet.
- [ ] After a new time zone, Overview, Leads and Tasks show times in it, and the search and filters on Leads are still there.
- [ ] Type a closing time without saving, then save the website: the typed time is still there.
- [ ] The hours are the same on the web, also with the phone in another time zone.

Conversion feedback:
- [ ] Change an event and save: the web shows it. Mark a test lead: a row appears in the log.
- [ ] Change two statuses on a slow connection, tap Save, then tap a notification of another client project: a message says that not all changes were saved. The same with sign-out: no message.
- [ ] A log with more than 50 events: scroll to page 3, go offline, pull to refresh. The rows stay and a message says it could not refresh. Online again, scrolling goes on with none missing or twice. The same in Inbox, Leads, Contacts and Support.
- [ ] A chat with more than 100 messages: receive a new one, then load earlier messages twice. The history goes back to the first message.

Pipeline stages:
- [ ] Add, rename, move and delete a stage (empty, and with leads): the web board shows the same and no lead is lost.
- [ ] Delete a stage that holds only a test lead: it asks where the leads go, and the words mention test leads.
- [ ] Open Delete on a stage with leads, choose a target, delete that target on the web, then tap Delete: it says the target is gone and asks again.
- [ ] Tap Move up twice quickly: the stage moves one place.

All settings screens:
- [ ] Leaving with something changed asks first: header arrow, iPhone swipe and Android Back. Changing the client project leaves nothing of the old one on screen.
- [ ] With no network, every Save and action is off and says why.

## M19 S1 · Client projects

- [ ] Tiles and cards match the web, for a manager and for the super admin.
- [ ] Creating a test client project works with and without a first user's email, and the email arrives.
- [ ] On a weak connection, creating never makes the same client project twice. (Seen in a browser build with a lost answer.)
- [ ] A client project's icon shows as on the web (see M24 S7), and the initials show otherwise.
- [ ] Opening one from the list changes every tab to it.
- [ ] Leaving the form with something typed asks first: header arrow, iPhone swipe and Android Back. (Seen in a browser build for the header arrow.)
- [ ] Closing the edit form, the new form or the contact delete sheet while it saves, on a slow connection: the screen under it stays open, and a failure is still told. (Seen in a browser build.)
- [ ] Create a client project on the web while the app is open, pull down in Client projects and tap it: its own Overview opens.

## M24 S7 · Client project icons

Four test client projects, each with a website that has one kind of icon: a PNG, an ICO with a PNG inside, an SVG, and none.

- [ ] Client projects, the project picker, the Menu, the chip on every tab and Connections show the same icon as the web for the first three, and initials for the fourth. No empty square.
- [ ] A dark logo is seen on its light square, in Light and in Dark.
- [ ] An SVG with a gradient, a mask or letters looks as on the web (drop shadows are left out). Opening the list does not end the app.
- [ ] Sign out and in as another person: the icons are asked for again.

## M19 S2, S3 · Team and audit log

- [ ] The super admin invites, disables, enables and resends for a manager. A manager has no Team and no Audit log in the Menu, and a link to them opens nothing.
- [ ] Audit log: the same filters give the same entries as the web, also around midnight; scrolling loads past 50.
- [ ] Audit filters at the largest text size, with the long Action list open: every row can be read and reached.
- [ ] Sign out with the audit log open, sign in as a manager: no entry shows.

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

Account, forms and fields (M16 S3), with test accounts only:
- [ ] A Meta connection signed in on the web: Change, choose forms, check fields, save. The app returns to the connector and the web shows the same. Back then goes to Integrations.
- [ ] Sign in to Meta or TikTok on the web and close before choosing the account: the phone shows "Setup not finished", Continue and Disconnect, and Continue finishes it.
- [ ] A TikTok ad account without forms says that there are no lead forms yet, not that there is no ad account.
- [ ] Airplane mode right after "Connect this Page", back online, tap the main button: the forms appear, with no error.
- [ ] Two forms: delete one on the web, then save the fields on the phone. The other form is saved and the message names the deleted one.
- [ ] Google: a customer ID typed with spaces saves; press and hold copies the whole link and key; a test lead sent with that key arrives.
- [ ] Two forms with different fields: a test lead of each arrives with the right fields.
- [ ] Back, the iPhone swipe and Android Back with unsaved ticks, customer ID or fields ask first.
- [ ] A failed setup save because one form was deleted: Back still asks about the fields that are not saved.
- [ ] The session ended on another phone during a setup save: the sign-in page shows, without a message over it.
- [ ] A tapped notification of another client project on a setup screen shows "not the client project you chose".

## M16 S2, M20 · Sign in to a platform from the app (switched off until S0 passes)

**S0 first**, with a made-up code, on real phones. While it has not passed, `MOBILE_PLATFORM_CONNECT` stays unset and the app shows "Connect on the web".

- [ ] iPhone, iOS 17.4 or later: the sign-in window hands the `https` address back to the app. Note which entry Apple needs: `applinks`, `webcredentials` or both.
- [ ] Android 12 or later, with Chrome and with Samsung Internet as the default: the address opens the app and the browser closes over it. `adb shell pm get-app-links <package>` says `verified`.
- [ ] Without the app, the link shows our page in the browser, and the code is gone from the address bar.
- [ ] A second test app that claims the same address does not get the link.
- [ ] Other pages of tech.sharkx.ae still open in the browser, not in the app.

Then, with test accounts and a test client project only:
- [ ] Switched off: every connector shows "Connect on the web", and it opens that client project's integrations.
- [ ] iOS below 17.4 and Android 11: also "Connect on the web".
- [ ] Each platform that is open: sign in, choose the account, and the web shows the same.
- [ ] Cancel, and close the browser: the connector is as before, and Connect works again.
- [ ] Android: a sign-in that worked is never told as cancelled; switching to an authenticator app and back does not end it; Back and the recent apps list behave.
- [ ] Android: cancel, try again, then finish in the first browser tab: nothing is connected, and the message says cancelled.
- [ ] No network when coming back, and more than ten minutes at the platform: a clear message, nothing connected.
- [ ] The app killed during the sign-in: it says that the sign-in must start again. Nothing is connected.
- [ ] A return link copied into a mail or chat and tapped: nothing is connected.
- [ ] Sign out, or change the client project, while the browser is open: nothing is connected.
- [ ] No "not found" screen flashes when the link arrives.
- [ ] Flight mode just after approving at the platform: it says that the sign-in may have worked, and the card is right after a refresh.
- [ ] A push of another client project tapped while the browser is open: nothing of the first project is shown under the second.
- [ ] 200% text on step 1 and on the last screen: "Continue to ..." can still be understood.
- [ ] Google Reconnect warns about the new key first; the old key stops and the new one works.
- [ ] The Railway request logs do not keep the part after `?` of `/api/oauth/...` addresses.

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
- [ ] iPhone on its side, and 200% text: the chat title stays inside the header (M23-34).
- [ ] iPhone: after sending a file picked from Files, no copy is left in the app's `tmp/<app id>-Inbox` folder (M23-37).
- [ ] A lead deleted on the web, then a refresh in the app: it leaves the screen, also on the Pipeline board (M23-21).
- [ ] As a client user: "New ticket" opens and sends (M23-30).

## M22-01 · Uploads without a session (try behind the real host)

- [ ] With an expired session, send a file of almost 16 MB in a chat: the app signs out and does not say "check your connection". The same with an import file of almost 5 MB.
- [ ] With a valid session both uploads still work.
- [ ] Sign the person out on another device during a slow upload: the file is refused.

## Push, before it is switched on (needs a build with push)

- [ ] App closed: tap a push of a lead, task, new message, connector and ticket. Each opens its own screen, not Overview. The same when the session has ended: sign in, then that screen opens.
- [ ] After sign-out, also offline, and after the session has ended by itself: the phone gets no push, and Notifications does not show "on" for the next person.
- [ ] A push arrives once, also while the worker is being redeployed.
- [ ] One person on two phones, one signed out: only the other gets the push.
- [ ] Android: tap a push, then Back, then open the app from the recent apps: the push does not open again.
- [ ] App not opened for more than 12 hours: no push arrives. This is how it is built today; Vansh decides if it stays.

## Maestro flows: written, not run

`menu-client`, `menu-staff`, `contacts`, `pipeline`, `clients`, `client-users`, `business-hours`, `pipeline-stages`, `audit` in `app/.maestro/`.
