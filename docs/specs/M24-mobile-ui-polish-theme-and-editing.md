# M24 · Phone app: cleaner screens, light and dark theme, editing like the web

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Builds on: [M10](M10-mobile-ui-alignment.md), [M16](M16-mobile-integrations.md), [M17](M17-mobile-project-settings.md), [M19](M19-mobile-clients-team-audit.md) · Web specs: [L7](L7-lead-edit-delete.md), [R18](R18-contact-cards-and-lead-fields.md) · Est. 7 d · Tracker: none

**Requested by Vansh on 2026-12-29**, after the first test on a Galaxy S25 Ultra. Status: built and reviewed on `app-changes` on 2026-12-29 ([report](../reviews/M24-report.md)); not run on a phone.

## Goal

The app looks made for a phone: short titles, tidy cards, sheets as tall as their content. A person can choose light or dark, and staff can correct a lead or a contact without going to the web.

## Decided by Vansh, 2026-12-29

| # | Decision |
|---|---|
| D1 | Stat cards: compact, two per row, short title on one line, number under it, no coloured line |
| D2 | Two themes, Light and Dark. **The app starts in Light.** The web does not change and still starts in Dark |
| D3 | Theme, time zone and "last updated" go in today's **Settings** page. Client users get a Settings page with only these |
| D4 | Lead editing as on the web, from Leads and from Contacts, and **Delete a lead** |
| D5 | Not added: editing tasks, deleting a chat. Deleting a client project stays on the web. Creating a task was added after phone feedback (Vansh, 2026-12-30): `POST /m/v1/projects/:projectId/tasks`, the web's service |

## Sub-features

| # | Sub-feature | Vansh's point | Est. |
|---|---|---|---|
| S1 | Light and dark theme | 2 | 2 d |
| S2 | Text, spacing and card rules, applied to every major card | 1, 6, and "every major card" | 1.5 d |
| S3 | Stat cards and Leads by source | 1, 6, 9 | 0.5 d |
| S4 | Settings for everyone, menu button, icons | 2, 3, 4, 5 | 0.5 d |
| S5 | Sheets as tall as their content | 7 | 0.5 d |
| S6 | WhatsApp number card | 8 | 0.25 d |
| S7 | Client project icons as on the web | 9 | 0.5 d |
| S8 | Edit and delete a lead | 10 | 1.25 d |

**Order:** S1 and S2 first, one after the other, because they touch nearly every screen. Then S3 to S8 in any order.

**Shared:** no new package, no migration, no change in `web/`. The api gets one wider and one new phone route (S8). The words stay in `app/messages/en`.

---

## S1 · Light and dark theme

**Today:** the app has dark only. `theme.ts` exports fixed colours, used about 330 times in 97 files, mostly in styles that are made once when the app starts. So a second theme needs a change in how styles are made, not only new colours.

**How**
- `sync-brand.mjs` also generates `lightRoles` and the light contrast pairs from the brand skill's `tokens.json`. No colour is invented.
- One theme provider at the root, `useTheme()`, and one helper that builds a screen's styles from the current roles. Every file that uses `colors` moves to it. A lint check then refuses a fixed `colors` import in a component.
- The choice is kept on the phone with `expo-secure-store` (already installed): `light` or `dark`, nothing else. It is read before the first screen shows, so there is no flash of the wrong theme. An unknown value means Light.
- The choice belongs to the phone, not to the person: it stays after sign-out and is used on the sign-in page too.
- Changing it applies at once, on every open screen, and loses nothing that was typed.
- The status bar icons, the Android navigation bar, the keyboard and system dialogs follow the app's theme, not the phone's.

**Rules for light**
- Page Mist, panels White, text Indigo, highlight Indigo. Rose is a dark-theme colour: never on a light panel.
- Ember (`danger`) is too weak as text on White. In light, a dangerous button has an Ember border and icon with an Indigo label (Sign out has no icon: phone feedback, 2026-12-30). An error text is Indigo with the alert icon.
- Our own chat bubbles stay Indigo with light text in both themes, as on the web.
- The monogram is Indigo on light and White on dark, from the real logo files.
- The status pills use 20 and 25 % tints of the palette: check them on White as well.
- Charts take their light colours from `chart-theme.json`.
- The Spectrum button is the same in both themes, with its Deep Void label.
- The opening animation (M12) stays dark in both themes: it is the brand's own moment.

**Done when**
- [ ] A fresh install opens in Light. After choosing Dark and restarting, it opens in Dark with no flash.
- [ ] Every screen, sheet, empty, loading, error and offline state was looked at in both themes, at 360 and 390 wide.
- [x] The contrast tests pass for both themes, for text, focus and icons.
- [x] No component has a fixed colour (the lint check proves it).

---

## S2 · Text, spacing and card rules

These rules hold for every card in the app. They are set once, in `theme.ts` and the shared components, not screen by screen.

**Text**
- **No wide capitals on the phone.** Today's `label` style (12 pt mono, capitals, wide letter spacing, about 85 uses) becomes normal text: Manrope Medium, 13 on 18, sentence case, no extra spacing, muted. It is changed in the style itself, so every screen follows. MQL, SQL and CSV keep their capitals: they are abbreviations.
- Titles use only the words they need. A title that does not fit at normal size gets a shorter text, not a smaller font.
- At large text sizes a title may wrap to two lines. It is never cut off.

| Style | Today | New |
|---|---|---|
| Small label | 12, mono, capitals, spaced | 13 on 18, Manrope Medium, sentence case |
| Stat number | 32 on 38 | 22 on 28, Sora Light |
| Card title | 17 on 22 | unchanged |
| Body | 15 on 21 | unchanged |

**Spacing** (only these steps)

| Where | Value |
|---|---|
| Screen edge | 16 |
| Between cards in a list | 12 |
| Between sections | 24 |
| Inside a normal card | 16 on all four sides |
| Inside a stat card and a small tile | 12 on all four sides |
| Title of a card to its content | 12 |
| Between groups inside a card | 12 |
| Between a line and the line that belongs to it | 4 |
| Icon to its text | 8 |
| Picture or logo to its text | 12 |
| Between two buttons | 8 |

**Card layout**
- The name is top start, the status pill or time is top end, on the same line. The long name wraps or shortens, never the pill.
- Second line: the facts that help to recognise it. Third line, muted: the rest. Not more than three groups.
- Everything lines up on one start edge. No empty row, no value alone on a line when there is room beside its title.
- A card is one touch target of at least 48 high. A second button in it has its own 48.
- Rows inside a card are separated by space or by a hairline, never both. The hairline starts where the text starts.
- One corner radius for cards (20) and one for controls (14). No card inside a card.

**Every major card is gone through once**, compared with these rules at 360 and 390 wide in both themes:

| Area | Cards |
|---|---|
| Overview | Stat cards, Needs attention, Stage snapshot, Leads by source, Recent leads |
| Leads | Lead card, lead page: contact, answers, meaning, notes, activity |
| Pipeline | Stage chips, lead card, stage card |
| Inbox | Chat row, chat header, lead bar |
| Tasks | Task row, task page |
| Contacts | Contact card, profile, lead inside a profile |
| Reports | Stat cards, chart card, bar rows, breakdown card |
| Integrations | Connector card, facts, WhatsApp number, Connections row, website form, import result |
| Client projects, Team | Client card, user card |
| Settings | Rows, day row, website card, stage row, mapping card, event card |
| Others | Support ticket, audit entry, Menu |

What is found is written in the report: card, what was wrong, what changed. Pictures before and after, in both themes.

**Today's faults already seen**
- Three different inner paddings: 16 on all sides, 16 by 12, and 12.
- `Needs attention` uses the big number and a sentence that takes three lines.
- `Leads by source` has 4 between name, bar and text, and 12 to the next source, so the lines run together.

**Done when**
- [ ] All cards in the table follow the rules, in both themes, also at 200 % text and in right-to-left.
- [x] No text in the app is set in capitals by a style (a test looks for it).
- [x] The brand skill says: the phone app uses sentence-case labels and starts in Light; the web keeps its labels and its Dark start.

---

## S3 · Stat cards and Leads by source

**Stat card** (Overview, Reports, import result)

```
+----------------+ +----------------+
| Leads, 30 days | | New today      |
| 11             | | 2              |
+----------------+ +----------------+
+----------------+ +----------------+
| First reply    | | MQL rate       |
| 22 min         | | 73%            |
+----------------+ +----------------+
+-----------------------------------+
| SQL rate                      36% |
+-----------------------------------+
```

- Two per row, three from 600 wide (M9). About 76 high, half of today.
- No icon and no coloured line. The number may still take the highlight colour when it asks for attention.
- An odd last card takes the whole row, with the title at the start and the number at the end.
- Reports keeps its line with the change from the period before, under the number, in small muted text.
- A screen reader still says the full name, such as "Median first reply: 22 minutes".

| Today | New title |
|---|---|
| Leads (30 days) | Leads, 30 days |
| New today | New today |
| Median first reply | First reply |
| MQL rate, SQL rate | unchanged |
| Waiting for review | To review |
| New leads waiting for a first reply | Waiting for reply |
| Overdue tasks | Overdue tasks |

**Needs attention** uses the same card, with an arrow at the end, because it can be tapped.

**Client projects: no stat cards.** The four on top of the list go; the list starts with the search. The web keeps them. "To fix" stays on each client's card and in Connections.

**Leads by source**

```
Leads by source

[G]  Google Ads                    3
     ===========================
     0 MQL   1 SQL        33% SQL rate

[in] LinkedIn                      3
     ===========================
     1 MQL   2 SQL        67% SQL rate
```

- Logo 24, then 12, then one column for name, bar and numbers, so all three start on the same edge.
- 8 between name, bar and numbers. 20 between two sources. No hairline.
- Name in body strong, the count at the end in body strong. The bar is 6 high.
- Numbers in normal small text: MQL and SQL at the start, the rate at the end. At large text the rate goes to its own line.
- The bar still compares with the biggest source. The whole block is one button to those leads, as today.

**Done when**
- [ ] On a 360 wide phone, all five stat cards and the start of Needs attention are visible without scrolling.
- [x] No title wraps at normal text size at 360 wide.
- [x] The Client projects list starts with the search.

---

## S4 · Settings, menu button and icons

**Settings for everyone.** The row "Settings" in the Menu is shown to staff **and** client users, also when there is no client project yet.

| Group | Rows | Who |
|---|---|---|
| **App** (first) | Theme: Light, Dark · Time zone · Last updated | Everyone |
| **{client project name}** | The six rows of today (M17); five since 2026-12-29 | Staff, with a client project |

- **Theme:** two choices side by side, the chosen one marked with a check as well as colour. One tap changes it.
- **Time zone:** the zone of the client project, in words: "Dubai (GMT+4)". For staff the row opens Business hours, where it is changed. A client user only reads it. Left out without a client project.
- **Last updated:** when this phone last got the numbers of Overview or Reports, in that zone. "Not yet" before that.
- **2026-12-29:** Client users left this list and is a Menu row in Setup, after Integrations, for staff (M13).
- A client user opens only `/settings` itself. The six project screens still refuse them, by link too, and the api still answers 403.

**Overview and Reports:** the line with time zone and "Updated" goes. Pulling down still refreshes. When a refresh fails, the notice that the numbers are old stays (M23-21).

**Top right on every tab:** a menu icon (three lines) instead of the person. Same place, same 48 target, same label "Open menu". Web and app draw it alike.

**Icons as on the web.** The shapes come from `web/src/components/ui/icons.tsx`; a test compares the shapes, so they cannot drift apart.

| Icon | Today in the app | New |
|---|---|---|
| Pipeline and Pipeline stages | Three columns | The web's branching icon |
| Settings | A sun-like wheel | The web's gear |
| Reports | Other axes and bars | The web's chart |
| Integrations | Other plug | The web's plug |
| Conversion feedback | Other lightning | The web's lightning |

Then every other icon that both have is compared once: same meaning, same shape. An icon that only the app has stays.

**Done when**
- [x] A client user can change the theme, and sees none of the six project rows.
- [ ] No time zone line and no "Updated" on Overview or Reports.
- [ ] The Menu, the tabs and Settings show the same icons as the web.

---

## S5 · Sheets as tall as their content

**Today:** most sheets always open at 90 % of the screen. A short one shows its text on top, its buttons at the bottom and nothing in between.

- **Every sheet is as tall as its content.** The most is 90 %; only then does the content scroll, with title and buttons in place.
- 20 on the sides, 16 between content and buttons, and the phone's own safe space plus 16 below the last button.
- These change: forgot password, contact filter, pipeline filters, move to stage, lead filters, mark lead, assign, note, export, report filters, report sort, WhatsApp on a computer, field target, disconnect, delete number, connections filters, opening time, time zone. The short ones that already fit stay.
- A list that loads inside a sheet keeps the height of its loading state or grows; it does not jump while a finger is on it. Time zone and other long lists open at 90 %.
- With the keyboard open, the field and the button stay visible.
- Today's note in `sheet.tsx` says the screens library put the button out of view at a lower height. Check that first on Android and iPhone. If "fit to content" fails for a sheet with scrolling, measure the content and give the height; do not go back to a fixed 90 %.
- From 600 wide a sheet stays a centred dialog (M9).

**Done when**
- [ ] No sheet has an empty area between its content and its buttons, at normal and at 200 % text.
- [ ] Mark lead, Note and every filter sheet work with the keyboard open on the smallest phone.
- [ ] Seen on one real Android phone; on iPhone, or written down as not tested.

---

## S6 · WhatsApp number card

```
+-----------------------------------+
| Old line               (x) Broken |
| +971 58 765 6498                  |
| Chat history: not started         |
|                                   |
| [     Reconnect on a computer   ] |
| [  Disconnect  ]  [    Delete   ] |
+-----------------------------------+
```

- The status pill is top end, on the line of the name. A long name wraps; the pill does not move below it.
- The number is grouped as on the web and always reads from left to right.
- The reason, when there is one, stands under the number, and the progress bar under the history line.
- Reconnect takes the whole row, only when it is needed. Disconnect and Delete share the next row; with one of them, it takes the row. At large text they go below each other.
- The same layout for the head of a connector (name, then pill at the end) and for a row in Connections.

**Done when**
- [x] Broken, needs attention, connected and not connected all fit at 360 wide.
- [x] A client user still sees no Delete.

---

## S7 · Client project icons as on the web

**Today:** the app draws PNG, JPEG, GIF and WebP. For ICO and SVG it shows initials, and many websites have exactly those. So the web shows an icon where the app does not.

- **ICO:** take the biggest picture in the file that is a PNG and draw that. An old ICO without a PNG inside keeps the initials.
- **SVG:** draw it with `react-native-svg` (already installed). The api only stores an SVG that passed its safety check. The app also refuses one that loads anything from outside or is over 100 kB, and shows the initials.
- Anything broken shows the initials, never an empty square.
- The icon stands on a light square in both themes, so a dark logo can be seen.
- **Everywhere the client project is named with a picture:** Client projects, the project picker, the Menu, the chip on the tabs, Connections. Some of these always show initials today.
- Icons stay in memory only, as today, and are emptied at sign-out.

This changes the rule in M19 S1 ("for SVG and ICO keep the initials"). Update it there.

**Done when**
- [ ] With one client each for PNG, ICO with PNG, SVG and no icon, web and app show the same.
- [x] Tests: a broken ICO, an SVG with a script, one with an outside picture, one over the size.

---

## S8 · Edit and delete a lead

**Today:** the phone can change only the name (`mobileUpdateLeadRequest`). The web changes seven fields and can delete.

**Who:** staff, as on the web (`lead.update`, `lead.delete`). A client user sees neither, and the api answers 403. They still mark leads, as today.

| Route | Notes |
|---|---|
| `PATCH /m/v1/leads/:id` | Takes the web's `updateLeadRequest`. An older app that sends only the name still works |
| `DELETE /m/v1/leads/:id?projectId=` | New. Twin of the web's: same service, `lead.delete`, one audit row |

**Edit lead** (a pushed screen, not a sheet)
- Fields in the web's order: name, phone, email, campaign, services, product, appointment. The web's limits, words and error texts (`leads.edit`).
- On top: "Name, phone and email belong to the contact: they also change on the contact's other leads and chats."
- The right keyboard for phone and email, both written from left to right.
- **Appointment:** a day and a time, chosen as in Business hours, in the client project's zone, with Clear. No new package. A day without a time cannot be saved: "Pick both a date and a time."
- Only changed fields are sent; an emptied field is cleared. Save appears when something changed and stays visible above the keyboard.
- Errors stand under their field: wrong phone, wrong email, number already used, and "Keep a phone number or an email so this contact can be reached."
- Leaving with changes asks first, also with Android Back and the iPhone swipe.
- After a lost answer: do not send again by itself. Read the lead again, and close the form only if it shows what was typed.
- After saving: "Lead updated", and Leads, Pipeline, Contacts, Overview, Inbox and the open lead show the new values.

**Where it opens**
- **Lead page:** a menu at the top end with **Edit** and **Delete**. The small pencil for the name goes: one way to edit, not two.
- **Contact profile:** Edit beside the name when the person has one lead, and on each lead when there are several, as on the web.
- **Lead card in the list:** no extra button. The page is one tap away.

**Delete lead**
- A sheet with the web's words: "Delete this lead?", what is deleted, "The contact and their WhatsApp chat stay." Cancel first, then the red button.
- Afterwards the lead page closes, a short message confirms it, and the lead is gone from every list and count.
- A second tap sends nothing. A lost answer: look again; if the lead is gone, it worked.

**Everything else the web can edit**

| On the web | In the app |
|---|---|
| Lead: details, status, owner, notes | Details with this spec; the rest is there |
| Contact: name, phone, email | With this spec, through the lead, as on the web. Delete is there |
| Client project: name, city, industry | There: the menu on its card, **Edit details**. S2 makes that menu easier to see |
| Client project: website, type, hours, stages, users, conversion | There, in Settings |
| Tasks: create and edit | Create and finish (create: phone feedback, 2026-12-30). Edit: **no** (D5) |
| Chat: delete | **No** (D5) |
| Client project: delete | **No**, stays on the web |

**Done when**
- [ ] Each of the seven fields changed in the app shows the same on the web, with one audit row and one line in the activity.
- [x] A phone number that another contact has is refused beside the field, and nothing changes.
- [ ] Deleting in the app removes the lead on the web; the contact and chat stay.
- [x] A client user: no menu, and both routes answer 403. Another client project: 404.

---

## Tests

- **Api:** both routes in the parity and coverage tests; super admin, manager, client user, other project; the name-only request of today.
- **App, unit:** the stored theme (missing, unknown, both values), contrast in both themes, titles that fit, sheet heights, icon shapes against the web, ICO and SVG, only changed fields sent, lost answers, sign-out and project change in the middle of a save.
- **Whole gate:** `node scripts/verify.mjs`, `pnpm bundle`, and the web's own tests unchanged.
- **On a phone** (added to [device-checks](../mobile/device-checks.md)): both themes on every tab, all sheets, Edit lead with the keyboard, 200 % text, TalkBack on the stat cards.

## Docs in the same work

- [mockups.html](../mobile/mockups.html): stat cards, Leads by source, WhatsApp number, Settings, menu button, Edit lead, and a light version (M13: a changed layout changes the mockup).
- M13 (Menu: Settings for client users), M17, M19 S1 (icons, no stat cards) and the brand skill (S2).

## How to build it

- One agent builds S1 and then S2. After that, S3 to S8 can be built side by side; each has its own files.
- Everything is built first, without a stop in between (Vansh, 2026-12-29).
- Then agents that built none of it review all of it against this spec, fix what they find, and run the whole gate.
- Last, Vansh looks at it on the phone.

## Out of scope

- "Same as phone" as a third theme, and any change to the web's themes, labels or stat cards.
- Editing tasks, deleting a chat, deleting a client project.
- Editing a lead's source, answers or date (the web cannot either).
- The round grey button with a gear in the test pictures: it belongs to Expo Go and is not in the real app.
