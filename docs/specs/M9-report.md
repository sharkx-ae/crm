# M9 · Device and screen compatibility: report

Spec: [M9](M9-device-compatibility.md) · Branch: `app-changes` · Status: **code done, device run not done**

Nothing below is claimed that was not run. "Not run" means no device or emulator was available to the builder; those rows need a person with the device (S4).

## 1. Decision recorded
Option A (adaptive phone layout, chosen by Vansh): content max 640 pt and centred, cards in 2 columns from 600 pt, sheets become centred dialogs from 600 pt, no new screens, tab bar stays at the bottom.

## 2. What was built (S1 to S3, in code)
| Rule | Where |
|---|---|
| Size classes from the **window** width: compact under 600, medium 600 to 839, expanded 840 and up. One hook, no device-model checks | `app/src/lib/layout/size-class.ts`, `use-size-class.ts` |
| Content column 640 pt centred; form column 420 pt (sign-in, emailed code) | `components/layout/column.ts`, `Screen` (`width="form"`), Leads, Inbox, Chat, project gate |
| Left and right safe areas always on (landscape notch, cutout, fold) | `withSides()` in `Screen`, used by every tab and by Chat |
| Lead cards: 1 column compact, 2 from 600 pt, without remounting the list (rows of cells). The pixel offset alone would show other leads after the column count changes, so the Leads tab remembers the first lead on screen and scrolls back to its row (`anchorRow`, `scrollToIndex`; row 0 goes to the top, header included). The row choice is unit tested; the scroll itself is **not run on a device** | `GridRow`, `chunk()`, `anchorRow()`, Leads tab, Overview "waiting for you" |
| Filter chips wrap on medium and up; stay a horizontal strip on a phone (phone layout unchanged) | Leads tab |
| Sheets: native bottom sheet on a phone, centred dialog (max 480 pt, dimmed screen, tap outside closes, lifted above the keyboard, at most 90% of the window and never taller than the space left above the keyboard, so the card scrolls inside instead of spilling out) from 600 pt | `components/layout/sheet.tsx`, `sheetOptionsFor`, root stack |
| KPI tiles: 2 columns compact, 3 from medium. A client sees 6 tiles (whole rows); staff see 5, so their last row is shorter and its tiles grow to fill it (as on a phone before M9) | `KpiTile`, Overview |
| Message bubbles: 82% of a 640 pt column is 525 pt, under the 560 pt limit (asserted in a test) | `size-class.test.ts` |
| Toast: centred, max 480 pt, clear of side insets | `toast.tsx` |
| Touch targets, font scale, Dynamic Type: untouched (44 pt / 48 dp, phone type scale) | no change |
| Expo config, on purpose: `supportsTablet: true`, `requireFullScreen: false` (Split View and Slide Over allowed), iPhone portrait only, iPad all four orientations, Android follows the sensor | `app/app.json` |

Decision to confirm (S3, "locked orientation"): iPhone stays portrait. Android phones **rotate** too, because Expo cannot lock phones and not tablets on Android without a new dependency. In landscape a phone is 600 pt or wider, so it gets the medium layout (640 centred, 2 columns, dialogs).

Expo prints one warning at prebuild: `ios.infoPlist.UISupportedInterfaceOrientations is set ... Ignoring "orientation": default`. Expected: iOS uses the explicit keys, Android uses `orientation: default`.

## 3. Checks that were run
| Check | Result |
|---|---|
| Size-class unit tests (widths 359, 599, 600, 839, 840, 1100, plus chunking and column rules) | pass (18) |
| Dialog height and list anchor unit tests (`dialog.test.ts`: keyboard-limited height, anchor row for 1 and 2 columns) | pass (6) |
| `pnpm typecheck`, `pnpm lint` (Biome, logical styles, hard-coded strings, no hex, no console), `pnpm test` (150, 22 files), brand sync | pass, re-run 2026-12-17 after the dialog height and list anchor changes |
| `pnpm bundle` (Metro export for iOS and Android) | pass, re-run 2026-12-17 after the same changes |
| Resolved Expo config: iPhone portrait only, iPad four orientations, full screen not required | confirmed by `expo config --type introspect` |

## 4. S2 checklist: device run
Mark each cell **pass**, **fixed** (add a screenshot reference) or **fail**. All cells are **not run** until a person fills them in.

| S2 item | iPhone SE | iPhone 15 / Pro Max | iPad (both orientations, Split View, Slide Over) | Android phone | Android tablet 8" / 10" | Fold open / closed / tabletop | Flip | Surface Duo |
|---|---|---|---|---|---|---|---|---|
| 1 Sign-in and emailed code (420 pt column, code keypad) | not run | not run | not run | not run | not run | not run | not run | not run |
| 2 Leads list, filters, detail (2 columns, wrapping chips, dialog) | not run | not run | not run | not run | not run | not run | not run | not run |
| 3 Mark lead sheet (3 choices visible, reason field above keyboard, on-screen and floating) | not run | not run | not run | not run | not run | not run | not run | not run |
| 4 Inbox, tasks, overview (bubbles, 2/3 tile columns) | not run | not run | not run | not run | not run | not run | not run | not run |
| 5 Navigation (swipe-back, tab bar clear of dock, gesture bar, hinge) | not run | not run | not run | not run | not run | not run | not run | not run |
| 6 Safe areas and cutouts | not run | not run | not run | not run | not run | not run | not run | not run |
| 7 App switcher snapshot hides content (iPad, multi-window) | not run | not run | not run | not run | not run | not run | not run | not run |
| 8 Hardware keyboard (Tab, Return, Escape closes a dialog) | n/a | n/a | not run | n/a | not run | not run | n/a | n/a |
| 9 Pointer and trackpad (pressed and focus state) | n/a | n/a | not run | n/a | not run | not run | n/a | n/a |

S3 (rotate with a sheet open, fold mid-scroll in 1,000 leads, split-screen at 1/3, 1/2, 2/3, freeform resize, 30-minute run): **not run**.
Play pre-launch report (Resizable, Large screen): **not run** (needs a release build uploaded).
iPad build in both orientations on TestFlight: **not run**.

## 5. Known limits to check on a device
1. **Escape closes a dialog** is not implemented: React Native core has no hardware-key handler on iOS. Android maps Escape to Back on most keyboards. Row 8 may fail on iPad; a fix needs a native module (needs approval).
2. **Hinge** (Surface Duo spanned): the app uses display-cutout safe areas only. There is no hinge-aware layout, so content may cross the hinge when the app is spanned. Not testable without the emulator.
3. **Rotating with a sheet open across the 600 pt line**: the route keeps the presentation it was opened with (the native stack does not re-present). The card re-lays out (a dialog card inside a bottom sheet, or a bottom-sheet-sized dialog), which works but may look slightly off. Check in S3. The sheet content is one element tree in both layouts (`SheetContent`), so the fields inside keep focus, cursor and scroll position when the layout switches; this is by construction and typecheck only, not run on a device.
4. **Dynamic Type 200%** on compact and medium: unchanged from M7, but the 2-column cards are narrower (about 300 pt), so long names truncate sooner. Check in S4.
5. **Maestro flows per device group** (sign-in, open a lead, mark it, rotate, return): not written. Maestro rotation commands depend on the runner version, so they should be written against a device.

## 6. Devices
Real devices used: **none** by the builder. Emulators used: **none**.
Not tested and why: every group in the spec's table. This session had no simulator, emulator or device attached.

## 7. Sign-off
Read and approved by Vansh before M8: ☐
