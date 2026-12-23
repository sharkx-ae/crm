# M0d · Mobile design rules (native-feeling, not the web made small)
Owner: M · Spec M1d (D31–32) writes the screens; M1, M3, M5 build to them · Release 5 · Parent: [M0](M0-mobile-app.md)

## Principle
The app is designed for a thumb, one hand, a moving person and a 6-inch screen. **The web portal at 375 px wide is not the mobile design.** Same brand, same data, same rules; different patterns. Nothing is ported from the web layout: the left rail, hover, tables, drawers, kanban drag and keyboard shortcuts do not exist on the phone.

## Web pattern → mobile pattern
| Web | Mobile |
|---|---|
| Icon rail on the left | **Bottom tab bar**, 4 tabs at most: Leads, Inbox, Tasks (staff) or Overview, More. Client users see Overview, Leads, Inbox only |
| Leads table with Indigo header | **Lead cards in a virtualised list** (name, source chip, status, time since). No table, no horizontal scroll |
| Lead drawer on the right | **Full-screen detail pushed on a stack**, swipe-back on iOS, system Back on Android |
| Filters row | **Filter chips under the search field**, "More filters" opens a **bottom sheet** |
| Marking buttons in a drawer | **Bottom sheet** with three large choices; "Not qualified" asks for the reason in the same sheet. Optional swipe action on a card |
| Dropdowns and date pickers | **Native pickers and action sheets** |
| Modals centred on screen | Bottom sheets (confirm, choose), full-screen only for forms |
| KPI grid of up to 6 tiles | 2-column grid of tiles, max 6, light Sora numerals |
| Hover, tooltips, Ctrl+K | None. Long-press only where there is also a visible control |
| Page reload / manual refresh | **Pull to refresh**, skeleton placeholders on first load |
| Kanban, pipeline editor, reports, wizard | Not on mobile (stay on web) |
| Inbox tabs Unread / All / Recent / Starred (R9) | **Segmented chips** under the search field; the unread count on the Inbox tab icon |
| Star a chat (R9) | Star button in the thread header, plus an optional swipe action on the chat row (a visible control always exists) |
| Photo, video, voice note, document bubbles (R7, R15) | Photo: thumbnail, tap opens a full-screen viewer with pinch-zoom. Video and voice note: the native player inline. Document: a file row (name, size, type icon) that opens the system preview or share sheet (M0 decision 8). Over 16 MB: the web wording "Too large to show here. Open it on the phone." |
| Composer bar with paperclip and Send (R8, R15; only if M0 decision 7 is b or c) | Bar fixed above the keyboard: a one-line field that grows to 5 lines, Send as the screen's one Spectrum primary (R15 D10), paperclip only for 7c, opening a native action sheet (Photo library, Camera, Document). Window closed or number not connected: the bar is replaced by one sentence saying why, same strings as web |
| Delete a chat, delete a number, CSV import (R9, R7, F7) | Not on mobile (stay on web) |

## Native behaviour every screen must have
- **Safe areas** (notch, dynamic island, home indicator, Android edge-to-edge and the system back gesture) respected on every screen.
- **Touch targets** at least 44 × 44 pt (iOS) and 48 × 48 dp (Android), 8 pt between targets. Primary actions sit in the **thumb zone** (bottom half), not at the top.
- **Keyboard:** screens with inputs avoid the keyboard, the right keyboard type per field (email, numeric, search), return key moves or submits, tap outside or scroll dismisses.
- **Sign-in:** the emailed code field uses one-time-code autofill (iOS and Android), numeric keypad, paste, and a resend timer. Password field supports the system password manager. "Trust this device" keeps the web wording.
- **States on every list and screen:** loading (skeleton), empty (one sentence, one action), error (retry), offline banner (read what is on screen, actions disabled with a reason), session expired (back to sign-in, nothing lost silently).
- **Feedback:** light haptic on marking and on pull-to-refresh release; a toast or inline confirmation after every mutation. No spinners over 300 ms without a skeleton.
- **Motion:** 150–250 ms, platform easing, no decorative animation; honour Reduce Motion.
- **Platform conventions:** iOS large titles and swipe-back; Android Material back behaviour and system navigation bar colour. Same brand, native interaction. No custom replacement for the system back button or share sheet.
- **Text:** supports Dynamic Type / font scale up to 200% without clipping; long names truncate with an ellipsis, never overflow; numbers use tabular figures.
- **Wording (R6):** the tenant is a "client project" in every title, picker, empty state and error ("No client projects yet", "Find a client project"); "client" and "client user" only name the person. Staff with no client project see one sentence and no create button (creating one is web only). A project with no client user shows no placeholder on mobile; it simply has no client activity. Same strings as web; keep the keys parallel to `web/messages/en`.
- **Data safety on screen:** the app hides its content in the app switcher snapshot, and nothing is written to disk (M0 decision 5). Copy to clipboard only for a phone or email the person taps.

## Brand on a phone (from `skills/yan-crm-brand-guidelines`, no new colours)
- Dark by default. Colours come from `assets/tokens.json` roles; components never hold a hex. The light theme is not in v1.
- Panels radius 20, controls and buttons radius 14, sentence-case buttons. **One Spectrum primary button per screen, Deep Void label.** Primary button is full width and fixed at the bottom of a form, above the keyboard.
- Fonts: Sora (headings, numerals), Manrope (interface), JetBrains Mono (small caps labels). Bundled, not downloaded at runtime. Minimum body 16 pt, minimum label 12 pt.
- Icons: SVG, 1.5 stroke, no emoji. Tab bar icons filled when selected plus a text label under each icon.
- Logo only through the brand asset: monogram (at least 24 pt) in the header, lockup (at least 96 pt) on sign-in and the splash, never both on one screen. Tagline "One is more." only alone. "Powered by SHARKX" as a plain text label on sign-in and More.
- Charts at most five series from `chart-theme.json`; on a phone a chart is one small chart per card, not a dashboard.
- Voice: clear, warm, confident, no exclamation marks. Error text says what happened and what to do.

## Screen inventory (M1d writes each one, with every state)
Sign-in, emailed code, forgot password (opens the web page in v1, see decision), sign-in error and locked states · Overview (staff and client, R13 order: tiles, Needs attention or Waiting for review, Leads per day, Stage snapshot, Leads by source, Recent leads) · Leads list · Lead filters sheet · Lead detail · Mark lead sheet (MQL / SQL / Not qualified + reason) · Assign sheet and notes (staff) · Inbox list with the four tabs and starred state · Chat thread with every message kind (text, photo, video, voice note, document, too large, not shown) and, per M0 decision 7, the composer states (typing, sending, sent / delivered / read ticks, failed with retry, window closed, number not connected, file chip with caption for 7c) · Photo viewer · Tasks list and task detail (staff) · More (account, language when M6, sign out, version, privacy policy, Powered by SHARKX) · splash and app icon.

## Quality bar (acceptance for M1d and for every screen after)
1. Each screen exists as a mockup at **390 × 844** (iPhone), **360 × 800** (small Android) and **375 × 667** (smallest supported iPhone), with loading, empty, error, offline states, and at 200% text.
2. Vansh approves the mockups before M3 starts. The build matches them.
3. Tested on **one real iPhone and one real Android phone**, not only simulators, before the beta (M7). Supported floor: iOS 16, Android 8 (API 26).
4. List scroll stays smooth with 1,000 leads (virtualised list); cold start under 3 s on a mid-range Android; no layout jump when data arrives.
5. Accessibility is **in v1, not in M6**: VoiceOver and TalkBack labels, focus order, contrast per brand roles, Dynamic Type, Reduce Motion.
6. No physical-direction styles (`start` / `end`, never left / right), so M6 RTL is a catalog and QA job, not a rewrite.
7. Phone first. Tablets and foldables must work, not look designed: M9 checks them and sets the adaptive rules (see [M9](M9-device-compatibility.md)).

## Open design decisions (Vansh)
1. **Invite acceptance and password reset in v1:** open the existing web page in the browser (recommended, cheap, same code as web) or build universal links back into the app (extra days, needs a domain association file).
2. **Light theme:** dark only in v1 (recommended) or follow the system setting.
3. **Mockups as:** HTML mock screens in an artifact for review (recommended, fast) or a design file made by SHARKX's brand team.
4. **Navigation library and UI libraries:** new dependencies need approval (candidates: Expo Router or React Navigation, a virtualised list, gesture and animation libraries, secure storage, haptics, font loading, an i18n library, a bottom sheet). The inbox adds a media player for video and voice notes and, only for M0 decision 7c, image and document pickers.
5. **Reply and documents** follow M0 decisions 7 and 8; the mockups show the states for the option chosen.

## Out of scope
Tablet layouts, widgets, watch, light theme, haptic patterns beyond two, custom transitions, illustrations, onboarding carousels, in-app tutorials.
