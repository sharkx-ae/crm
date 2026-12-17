# M9 · Device and screen compatibility (iPhone, iPad, Android tablets, foldables)
Owner: M · Days 56–57 · Release 5 · Tracker: none yet · Parent: [M0](M0-mobile-app.md) · Runs after M7 (hardening and beta), before M8 (store release)

## Goal
The app is comfortable on every screen our users are likely to hold: any iPhone, an iPad, an Android tablet, and a foldable (open, closed, split-screen, rotated). Nothing is clipped, stretched, unreachable or lost when the screen changes size while the app is open.

## Why this exists
M0d designs for a 6-inch phone and says tablets run the phone layout. Many of our users may work on a tablet or a folding phone. A phone layout stretched across 10 inches, or one that resets when a foldable opens, reads as broken. M9 checks that, fixes what fails, and decides how far to adapt the layout.

## Decision: option A chosen (Vansh)
| Option | What it means | Est. |
|---|---|---|
| **A. Adaptive phone layout (recommended)** | One layout that never stretches: content has a max width of 640 pt and is centred on wide screens; lists and cards reflow into 2 columns from 600 pt; sheets become centred dialogs from 600 pt. No new screens. | 2 d (this spec) |
| B. Two-pane on tablets and open foldables | From 840 pt wide, Leads shows the list on the start side and the lead detail on the end side. New work in M3 screens, new mockups, extra tests. | +4 d, new M9b |
| C. Phone layout letterboxed, as M0d says today | iPad and tablets show a phone-sized column. Cheapest, but looks unfinished on a 11-inch tablet. | 0.5 d |

**Option A is chosen.** The rest of this spec is written for A and says where B would add work.

## Devices to cover
| Group | Test devices (real where marked) | Notes |
|---|---|---|
| iPhone, small | iPhone SE (375 × 667) **real or simulator** | Smallest supported iPhone, home button, no notch |
| iPhone, standard and large | iPhone 15 (393 × 852) **real**, iPhone Pro Max (430 × 932) | Dynamic Island, home indicator, Dynamic Type up to 200% |
| iPad | iPad 10th gen (820 × 1180), iPad Pro 13 (1032 × 1376), both orientations, Split View and Slide Over | Runs as an iPad app only if option A or B; set in the Expo config |
| Android phone | Small 360 × 800, Pixel class 412 × 915 **real** | Edge-to-edge, gesture and 3-button navigation |
| Android tablet | 10-inch (800 × 1280) and 8-inch (600 × 960) **real or emulator** | Both orientations, multi-window |
| Foldable, book style | Galaxy Z Fold (about 884 × 2208 open, 904 × 2316 cover) and Pixel Fold emulators; real device if SHARKX has one | Open, closed, half-folded (tabletop posture), app continues without restart |
| Foldable, flip style | Galaxy Z Flip emulator | Tall cover screen, small external display |
| Dual-screen and others | Surface Duo emulator (spanned across the hinge) | Android 8 floor still applies; content must not sit under the hinge |

Real devices: at least one iPhone, one Android phone and one tablet. Foldables on emulator unless a real one is available. Say in the report which were real.

## Sub-features
| # | Sub-feature | Est. |
|---|---|---|
| S1 | Size classes and layout rules (compact under 600 pt, medium 600–839, expanded 840 and up), one hook used everywhere | 0.5 d |
| S2 | Fix list: stretched content, clipped sheets, wrong columns, tab bar and safe areas on every group above | 0.75 d |
| S3 | Rotation, resize and fold continuity (state survives) | 0.5 d |
| S4 | Compatibility run with a checklist and a signed report | 0.25 d |

## S1 · Size classes and layout rules
**Rule:** layout reads the **window** size (not the device model) through one hook, so rotation, split-screen and fold changes all work the same way. Never branch on "is tablet" or a device name.
- **Compact** (under 600 pt): the M0d phone layout, unchanged.
- **Medium** (600–839 pt): content column max width 640 pt, centred. Lead cards in 2 columns. Bottom sheets become centred dialogs, max width 480 pt. Bottom tab bar stays.
- **Expanded** (840 pt and up): as medium, plus the tab bar may become a side rail (start side) if option B is chosen. Otherwise the tab bar stays at the bottom, content stays centred at 640 pt.
- Touch targets stay at 44 pt (iOS) and 48 dp (Android) on every size. Do not scale controls up on tablets.
- Font sizes follow the phone scale, not the screen width. Dynamic Type up to 200% still holds.
- Only `start` / `end` in styles (M0d rule); verify the 2-column layout flips in RTL.

## S2 · Fix list (check each, fix what fails)
1. **Sign-in and emailed code:** form column at most 420 pt, centred; the one-time-code field and keypad work on tablet; no stretched full-width inputs.
2. **Leads list, filters, detail:** cards reflow, chips wrap rather than scroll off screen, filter sheet becomes a dialog, detail is readable at 640 pt.
3. **Mark lead sheet:** three large choices stay thumb-sized and visible; "Not qualified" reason field not hidden by the keyboard (on-screen and floating keyboards on iPad).
4. **Inbox, tasks, overview:** message bubbles max 560 pt; KPI tiles 2 columns on compact, 3 on medium and up, max 6 tiles.
5. **Navigation:** back gesture and swipe-back still work; tab bar is not hidden by the iPad dock, the Android gesture bar or the fold hinge.
6. **Safe areas and cutouts:** notch, Dynamic Island, punch-hole camera, display cutout, rounded corners, the hinge area on a Surface Duo.
7. **App switcher snapshot** still hides content (M0d data-safety rule) on iPad and Android multi-window.
8. **Keyboard:** hardware keyboard on tablet: Tab moves between fields, Return submits, Escape closes a sheet or dialog.
9. **Pointer and trackpad on iPad and Android:** every control has a visible pressed and focus state (no hover-only behaviour; M0d rule).

## S3 · Rotation, resize and fold continuity
- Rotate during sign-in, with a sheet open, with a half-typed note: nothing is lost, the open sheet or dialog stays open and re-lays out.
- Open and close a foldable while on lead detail, mid-scroll in a list of 1,000 leads: scroll position, selected lead, filters and typed text stay. The app does not restart or return to the first tab.
- Split-screen at one-third, half and two-thirds widths, and drag-resize on an Android tablet in freeform mode: no crash, no overlap, minimum window handled (shows the compact layout).
- Locked orientation: do not lock to portrait on tablets and foldables (the store and the OS expect rotation support); phones may stay portrait (decision recorded in the report).
- Fonts and images re-render sharp on every pixel density (1x to 3.5x).

## S4 · Compatibility run and report
- A checklist (one row per device group × screen × orientation × S2 item) in `docs/specs/M9-report.md`, each marked pass or fixed, with a screenshot reference for every fail that was fixed.
- Android: run the app on the emulator's resizable profile (phone, foldable, tablet) with the **Resizable** and **Large screen** checks of the Play pre-launch report; fix what Google flags.
- iOS: confirm the Expo config declares the supported device families and orientations on purpose (not by default), and that the choice matches option A, B or C.
- The report lists devices that were **not** tested and why. Nothing is claimed that was not run.

## Done when
1. Option A (chosen by Vansh) is written in the report.
2. Every row of the S2 checklist passes on every device group in "Devices to cover", on the real devices named in the report and on emulators for the rest.
3. Rotation, resize and fold keep state (S3), with no crash in a 30-minute manual run on one tablet and one foldable emulator.
4. No text clipped or overlapping at 200% font scale on compact and medium widths.
5. No content under the notch, island, hinge or system bars; no stretched content wider than 640 pt (option A).
6. Touch targets still at least 44 pt / 48 dp on every size; contrast and VoiceOver and TalkBack labels unchanged from M7.
7. Android release build passes the Play pre-launch large-screen checks; iPad build opens in both orientations in TestFlight.
8. `docs/specs/M9-report.md` exists, lists tested and not-tested devices, and is read and approved by Vansh before M8.

## Tests
Layout unit tests for the size-class hook (widths 359, 599, 600, 839, 840, 1100); a Maestro flow per device group (sign-in, open a lead, mark it, rotate, return); a manual fold script in the report. No new test dependency without approval.

## Dependencies
M7 merged (beta build exists). M1d mockups already approved; option B would need new mockups first. New dependencies need approval (CLAUDE.md): a window-size hook can use the framework's built-in dimensions API, so none is expected for A.

## Out of scope
A separate tablet design system, split-view drag and drop, stylus input, Stage Manager multi-window tuning beyond not crashing, desktop (Mac Catalyst, ChromeOS-specific features), widgets, watch, light theme, push notifications.
