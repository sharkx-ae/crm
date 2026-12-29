# M24 report: phone app, cleaner screens, light and dark theme, editing like the web

Spec: [M24](../specs/M24-mobile-ui-polish-theme-and-editing.md) · Branch: `app-changes` · Date: 2026-12-29 · Built from `d1d776b`, final code `3fb6f0d`, then two changes Vansh asked for after the report (below).

**Nothing was tried on a phone or an emulator.** Screens were drawn with a web rendering of the app and invented data.

## In short

- S1 to S8 are built and pushed.
- Four reviews by agents that built none of it, then fixes, each fix checked by an agent that did not write it. No Critical, High or Medium finding is open; R1-2 was closed after the report (below).
- `web/` is unchanged. The api changed only in `modules/mobile` (two phone routes). One new package, `expo-navigation-bar`, added after the report with Vansh's yes; no database migration.

## What was built

| Part | Built |
|---|---|
| S1 | Light and Dark from the brand tokens, Light first, kept on the phone and read before the first screen (1 s limit, then Light). One theme provider and `themed()` styles; a lint check refuses a fixed colour import. `app.json` follows the chosen theme; the splash stays dark. |
| S2 | No wide capitals, the new text sizes, one spacing scale and one card shell in `theme.ts` and shared parts. Every card in the table was gone through (below). |
| S3 | Compact stat cards (two per row, three from 600 wide, odd last one full width), Leads by source in one column, no stat cards on Client projects. |
| S4 | Settings for everyone with Theme, Time zone and Last updated; three-line menu button; the web's icon shapes, held by a test. |
| S5 | Every sheet is as tall as its content, at most 90 %. |
| S6 | New WhatsApp number card (grouped number, pill on the name's line, buttons as specified), one head for connectors and Connections. |
| S7 | ICO (biggest PNG inside) and SVG client icons in all five places; an SVG is rewritten with only known elements before it is drawn. |
| S8 | `PATCH /m/v1/leads/:id` takes the web's request, new `DELETE /m/v1/leads/:id`; Edit lead screen, menu on the lead page, delete sheet, Edit on the contact profile. |

Docs updated: mockups, M13, M17, M19, the brand skill, [device checks](../mobile/device-checks.md).

## Before you test on a phone

- **Deploy the api from `app-changes` first.** An older api has no delete route and takes only the name. `main` and `master` have no phone routes at all.
- The `app.json` theme setting reaches an installed app only through a new native build.

## Test numbers (final code)

| Check | Result | Before M24 |
|---|---|---|
| `node scripts/verify.mjs --all`, api | 193 files, 3263 passed, 12 skipped | 192 files, 3256 passed, 12 skipped |
| web | 114 files, 1586 passed, 5 skipped | the same |
| app | 161 files, 1684 passed | 142 files, 1335 passed |
| `pnpm bundle` (iOS and Android) | exit 0 | not run |
| `npx expo-doctor` | 18 of 20 passed | the same 2 fail on `d1d776b` |
| web e2e, whole suite | 60 passed, 9 failed, 20 skipped, 2 did not run | `master`: the same numbers, the same 9 tests |

- **expo-doctor:** the two failing checks call Expo and React Native Directory servers that this session cannot reach. `master` has no `app/`, so the comparison is with `d1d776b`.
- **e2e:** 7 of the 9 (six in `workspace.spec.ts`, one in `trusted-device.spec.ts`) passed when their files were run on their own, so they fail only in the full run here. The other 2 (`client.spec.ts:20`, `f15b-smoke.spec.ts:177`) fail on `master` too; why was not looked into. The e2e run was made on web and api code that is identical to the final code.
- **To run e2e here,** three things were worked around outside the repository: the container has no IPv6 (the api listens on `::`), it has its own `INTERNAL_API_TOKEN` that overrides the test's, and its Chromium is older than the pinned Playwright.

## Findings and fixes

Weights: R1 spec, R2 design, R3 lead edit and api, R4 nothing broken, V checks of the fixes. "Fixed" means a different agent confirmed it.

| ID | Weight | Where (under `app/src`) | What went wrong, and how to see it | State |
|---|---|---|---|---|
| R1-1 | High | `lib/layout/sheet-size.ts` | Android with a navigation bar: the keyboard covered part of a tall sheet's button (filters with a search). The test held the same wrong sum | Fixed |
| R2-1, R1-3 | High | `components/integrations/connector-head.tsx` | 360 wide, beside "Needs attention": names broke inside words, up to 7 lines in Connections | Fixed: name and pill take the full width, the logo moved to the second line. A word wider than about 119 still breaks ("Pharmaceuticals") |
| R1-2 | Medium | `app/_layout.tsx`, `app.json` | Android navigation bar buttons do not follow the chosen theme (three-button phone, choose Dark) | Fixed after the report, see below; not seen on a phone |
| R2-2 | Medium | `components/ui/chip.tsx`, `stage-chips.tsx` | Light: the chosen chip was hard to see | Fixed: thicker edge |
| R2-3 | Medium | `components/contacts/profile-lead.tsx` | The pill dropped below the facts (contact with two leads) | Fixed |
| R2-4 | Medium | `components/support/ticket-status.tsx` | Light: the ticket pill had no visible shape | Fixed (the edge is faint) |
| R2-5 | Medium | `app/(tabs)/_layout.tsx` | The Inbox badge used the library's red | Fixed in code, the badge was not drawn |
| R2-6 | Medium | `components/overview/panels.tsx`, `mapping-card.tsx` | Stage snapshot pill not level with its numbers | Fixed |
| R3-1 | Medium | `app/contact/[id].tsx` | Company profile: deleting the person's only lead said the contact was gone, though colleagues remained | Fixed |
| R3-2 | Medium | `lib/leads/edit.ts` | After a lost answer a saved phone was not recognised, and a cut-off number could count as saved | Fixed |
| R4-1 | Medium | `app/lead-delete.tsx` | Against an api without M24, Delete said "deleted" and deleted nothing | Fixed |
| R3-3, R3-7 | Low | `app/lead-edit.tsx`, `lead-delete.tsx` | Project change or another screen on top during a save closed the wrong screen; a form opened by link had nowhere to go back | Fixed |
| R3-4 | Low | `lib/leads/lead-saved.ts` | The reading after a save could undo a newer change | Fixed |
| R3-5, V1-1 | Low | `lib/data/task-store.ts` | Tasks kept a lead's old name | Fixed |
| R3-6, V1-2 | Low | `app/lead-edit.tsx` | After a lost answer, typing the old value back hid Save | Fixed |
| R3-8 | Low | `app/lead/[id].tsx` | A lead deleted earlier closed without a word when opened again | Fixed |
| V1-3 | Low | `lib/leads/edit.ts` | A phone typed with an extension was not recognised after a lost answer | Fixed |
| R4-2 | Low | `lib/theme/theme-choice.ts` | A theme read that never answers would hold the splash | Fixed |
| R1-5, R2-8 | Low | `stage-chips.tsx`, `status-label.tsx` | 200 % text: stage name and "Not qualified" cut | Fixed |
| R1-10, R2-9 to R2-15, R2-17 | Low | several | Two spacings; From and To cut; selection bar off screen; audit time; "Add" level; menu inset; double check; field inset; thousands separators | Fixed |
| R2-7 | Low | `connector-card.tsx` | An arrow alone on its own row | Fixed |
| R1-11 | Low | `app/.maestro/clients.yaml` | The phone flow looked for a removed card | Fixed, flow not run |
| R1-8 | Low | `lib/format/phone.ts` | Some countries' numbers are not grouped | Partly: Morocco and Indian mobiles added; Germany, Russia, UAE 800 show as stored |
| R4-3 | Low | spec line 266 | The sample number in the spec may be a real one | Replaced in code, tests and docs; stays in the spec, Vansh's decision |
| V2-1 | Low | `chip.tsx` | The first chip fix made rows jump on a tap | Fixed |
| V2-3 | Low | `profile-lead.tsx` | Arrow and pencil at different heights | Fixed |
| V2-2 | Low | `connector-head.tsx` | A connector's own page: the small logo stands alone under the name | Open |
| R1-4 | Low | `components/layout/project-title.tsx` | Long client project names are cut in headers | Stays, Vansh's decision |
| R1-6 | Low | `app/reports.tsx` | Two chart captions still name the time zone | Stays, Vansh's decision |
| R1-7 | Low | `lib/nav/menu.ts` | Settings shows the web's gear; the web's side menu shows sliders | Gear stays, Vansh's decision |
| R1-9 | Low | `lib/data/updated-store.ts` | "Last updated" is forgotten when the app is closed | Open |
| R1-12 | Low | spec | Status line and report were missing | Done with this report |
| R2-16 | Low | `components/reports/trend-chart.tsx` | Light: the Rose end of the trend line and quiet bars are under 3:1, as the brand chart file draws them | Line and bars fixed after the report, see below. The Violet dot in the SQL pill is unchanged |
| R2-18 | Low | reports, time wheels | Right-to-left faults; the app has only English today | Open |
| R3-9 | Low | `api/src/modules/mobile/routes.ts` | An older app's blank name or unknown key is now accepted, as the web accepts it (the real app sends neither) | Left, follows the spec |

**Smaller things noticed, not fixed:** words can still break beside "Needs attention" between 115 % and 130 % text; in the contact filter the content moves when "Clear" appears; a phone typed without a country code would count for both +971 and +212 after a lost, never-made save; other sheets (mark lead and the like) close by the same rule R3-3 changed for edit and delete.

**Seen in the final pictures, all Low, not fixed:** "Last lead 4 h" can break before the "h" on an integration card; a long client name beside "Needs attention" takes four lines, in whole words; integration cards with nothing to say show only a small logo on the second row; in a contact's list of leads the pill ends about 40 in from the card's edge, beside the arrow and pencil.

## After the report

Vansh answered the open questions on 2026-12-29. These two changes were checked by their author with tests only: no other agent reviewed them and no screen was drawn.

- **Android navigation bar (R1-2):** `expo-navigation-bar` 58.0.4. The buttons follow the chosen theme, and stay light during the opening animation. The system's own strip behind them is switched off, or the buttons could not be changed. It needs a new app build.
- **Faint Light charts (R2-16):** quiet bars went from Indigo at 20 percent (1.46:1 on a panel) to 55 percent (at least 3:1). The trend line stops at Violet (3.1:1) instead of Rose (2.34:1). Dark is unchanged.

## Cards

| Card | What was wrong | What changed |
|---|---|---|
| Overview: stat cards | Tall, 32 numbers, labels and numbers cut at 200 % | 12 inside, 22 number, no icon or line, one per row at large text |
| Overview: Needs attention | Big number, three-line sentence | Tile with "Waiting for reply", number and arrow |
| Overview: Stage snapshot | Rows spread out, pill off the line, "Not qualified" cut | Rows together, pill level, wraps at large text |
| Overview: Leads by source | Lines ran together | Logo, then one column; 8 inside a source, 20 between |
| Overview: Recent leads | Tight, cut at large text | Shared card, name and time first, nothing cut |
| Leads: lead card | Four or five loose rows, name and owner cut | 16 all round, three groups, time at the end of the name line |
| Lead page: contact | Email and phone squeezed at 200 % | Circle above at large text |
| Lead page: answers, meaning, notes, activity, tasks, owner, stage | Cut labels, uneven gaps, task rows under 48 | Sentence case, wraps, 4 and 12, rows at least 48 |
| Pipeline: stage chips | Long name cut; chosen chip unclear in Light | Scroll sideways, wrap at large text, thicker edge when chosen |
| Pipeline: lead card, stage card | As the lead card | As the lead card |
| Inbox: chat row | Name cut, uneven gaps | Name and time on a line, hairline from the text |
| Inbox: chat header, lead bar | 12 between buttons | 8; a long chat title can still end in an ellipsis |
| Tasks: row and page | One cut line | Two lines; title and value on one line on the page |
| Contacts: contact card | Pill at the bottom, hairline and space both | Pill at the end of the name, three groups |
| Contacts: profile, lead inside | Card inside a card, uneven sections | Rows with a hairline; pill top end; Edit beside them |
| Reports: stat, chart, bars, breakdown, response time | Capitals by hand, cut labels | Plain labels, wraps, shared gaps |
| Integrations: connector card, Connections row | Pill on its own row, names broken | Name and pill first, logo and facts second |
| Integrations: facts | Value cut | Label and value on one line |
| Integrations: WhatsApp number | Name cut | New layout (S6) |
| Integrations: website form, import result | Uneven gaps, names cut | 12 between groups, nothing cut, thousands separators |
| Client projects: client card | Faint menu, stat cards on top | Framed menu, list starts with search |
| Team and client users: user card | Faint menu, text ran out at 200 % | Framed menu, wraps |
| Settings: rows, day row, website card, stage row, qualification, mapping, event | Hairlines from the edge, faint menu, pill off line | Hairline from the text, framed menu, levelled |
| Support: ticket card and page | Pill on its own row | Pill at the end, visible in Light, one check in the status sheet |
| Audit: entry | Zone line touched the edge, time centred | Time on the name's line, gaps fixed |
| Menu | Uneven groups | 24 between groups, hairlines from the text |
| All sheets | Fixed tall height with an empty area | As tall as their content |

Pictures (before: `d1d776b`, which had Dark only; after: Light and Dark) are in [m24-pictures](m24-pictures/). They are a web rendering, not a phone.

## Choices made where the spec was silent

- **Theme:** in Light a danger button gets the alert icon; fields are White; Rose marks become Indigo; "large text" means above 130 %.
- **Words:** "Waiting for reply"; the leads search hint is "Name, phone, email", and only "Search" at large text.
- **Sheets:** time zone, a long project picker and report filters with a campaign search open at 90 %.
- **Numbers:** the app groups GCC and a few other countries itself (no phone library); others show as stored.
- **Icons:** without a client icon the app keeps its initials circle (the web draws a square). An SVG loses filters, markers, text on a path and blend modes; anything the Android renderer cannot read shows initials.
- **Connections:** the client's picture and the platform logo stand on the second line (the web shows no picture there).
- **Settings:** "Last updated" is per client project and in memory only.
- **Lead edit:** deleting a lead that is already gone counts as deleted; appointment years run from 2 before to 5 after.

## "Done when"

Ticked in the spec only where a test or a check really covers the line. Everything else needs a phone, a side-by-side look at the web, or your decision; the phone steps are under M24 in [device checks](../mobile/device-checks.md).
