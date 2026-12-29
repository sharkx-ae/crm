# M12 · Splash screen with a short brand animation

Owner: M (mobile) · Branch: `app-changes` · Parents: [M0d](M0d-mobile-design.md) (motion, logo rules), [M1](M1-mobile-design-and-foundation.md) (fonts and splash gate) · Brand: `skills/yan-crm-brand-guidelines` · Tracker: none

## Goal

When a person opens the app they see the YAN CRM lockup (logo and name) on Deep Void, drawn in with one calm animation, and the app opens on the right screen with no white flash, no jump and no second logo.

## What exists today

- `app.json` configures `expo-splash-screen` with `assets/splash-lockup.png` (white lockup, 220 wide) on `#07081F`.
- `src/app/_layout.tsx` calls `SplashScreen.preventAutoHideAsync()`, waits for the three fonts, then `Gate` hides the splash when the stored session check ends (`state.status !== 'booting'`).
- While booting, `Gate` shows an empty Void view. The native splash is static: there is no animation.
- `<YanLogo>` draws the lockup from the real brand paths (`logo.generated.ts`) and clamps it to the 96 pt minimum.

## The idea: two layers, one picture

A native splash cannot animate. So the screen has two layers that look identical at the hand-off:

1. **Native splash** (`expo-splash-screen`): the lockup on Void, still. It is on screen from the first frame until JavaScript is ready. Unchanged apart from the size rule in S1.
2. **Animated splash** (a React component): the same lockup in the same place and size, which then plays the animation. When the native splash is hidden, the person sees the picture continue, not change.

No new dependency. Use React Native's own `Animated` with `useNativeDriver: true` (the skeleton already does) and `react-native-svg` for the line (the primary button already does). `react-native-reanimated` and Lottie are **not** used.

## What the person sees

The entrance takes 400 ms and the exit 200 ms, so a normal start adds about 0.6 s at most. Each step is 250 ms or less (`tokens.json` → `motion.maxMs`).

| Step | When | What happens |
|---|---|---|
| 1 | 0 ms | Lockup is already there, as in the native splash, at full opacity |
| 2 | 0–250 ms | The lockup settles: it rises 8 pt and scales from 0.97 to 1 with `Easing.out(Easing.cubic)`. This is the only movement of the logo |
| 3 | 150–400 ms | A **Spectrum hairline** (2 pt, radius 1, 96 pt wide, centred, 24 pt under the lockup) draws from the start edge to the end edge (`scaleX` 0 → 1). Spectrum runs cool to warm and is never reversed |
| 4 | until ready | The hairline holds still. It does not loop and does not pulse |
| 5 | exit | The whole splash fades out in 200 ms, and the app is under it |

The lockup **is** the name: the YAN wordmark with its CRM descriptor. Do not add the product name as text, do not retype it, and do not show the monogram beside it.

### What it must not do

- No bouncing, spinning, glowing, particles, sound or haptics.
- No Convergence graphic (the guide limits it to the sign-in cover and empty states).
- No tagline on this screen (see question 1).
- No progress bar, percentage or "Loading" text. Loading is the app's job, and the splash only waits.
- Never recolour, tint, outline or put a gradient on the lockup. It stays Pure White, as `<YanLogo>` draws it. Only the hairline uses Spectrum, and the screen has no button, so the one-Spectrum-thing rule holds.

## S1 · Native splash

- Keep `assets/splash-lockup.png` (generated from the brand skill by `pnpm sync:brand`; do not edit the PNG). Keep `backgroundColor` `#07081F`.
- Set `imageWidth` to **220**, the width the animated lockup uses, so both layers match. Read the width from one constant, not two numbers.
- Android 12 and later draws its own splash from the app icon and ignores `image`. Set `android.splash` / the plugin's `android` block so the system splash shows the Void background with the monogram-free lockup where the platform allows it, and **check on a real Android 12+ phone**. If the platform forces the icon in a circle, accept that and make the animated layer start at its own fade-in (step 2 only) so there is no visible jump. Write the result in the report.
- iPad: same image, centred, `resizeMode: contain`.

## S2 · The animated splash component

Add `src/components/brand/animated-splash.tsx` (named export `AnimatedSplash`).

- Props: `ready: boolean` and `onDone: () => void`.
- It renders full screen, absolutely positioned above the app, background `colors.page`, lockup through `<YanLogo width={SPLASH_LOGO_WIDTH}>` centred on the **window**, not the safe area, so it sits where the native splash drew it. On a tablet or foldable (M9), the width stays 220 and the lockup stays centred, whatever the window size or rotation.
- The hairline is an SVG `Rect` with a `LinearGradient` whose stops come from the generated Spectrum tokens in `tokens.generated.ts`. No hex in the component (`check-no-hex` stays green). Animate a wrapping `View` with `transform: scaleX`, with its origin at the start edge, so it grows from the start in both reading directions (`start`, never `left`).
- Durations and easing live in one `splashMotion` object next to the component, each value checked against `motion.maxMs` by a unit test.
- Mark the splash `accessibilityElementsHidden` and `importantForAccessibility="no-hide-descendants"` while it plays, and announce nothing. The logo's own label ("YAN CRM") is for the sign-in screen. A screen reader should not hear the name twice on one launch.
- Text size changes nothing here: there is no text.

### Reduce Motion

Read `AccessibilityInfo.isReduceMotionEnabled()` once on mount and subscribe to `reduceMotionChanged`. With Reduce Motion on:

- No rise, no scale, no hairline drawing: the lockup and the hairline are simply there.
- The exit is a plain 150 ms fade (a fade is allowed; nothing moves).
- The splash still waits for `ready`, as normal.

## S3 · Hand-off and timing

Change `src/app/_layout.tsx` so there is one gate and one source of truth for "ready":

1. Fonts loaded **and** `state.status !== 'booting'` → `ready`.
2. When the animated splash has painted its first frame (`onLayout` of its root), call `SplashScreen.hideAsync()`. This is what makes the hand-off seamless. Do not hide the native splash before this frame.
3. When `ready` is true **and** step 3 of the animation has finished, play the exit, then call `onDone` and unmount the component.
4. The splash never adds more than the animation itself: if the app is ready after 100 ms, wait only until step 3 ends (about 400 ms), then exit. If the app is slow, the splash simply holds its last frame.
5. **Safety:** after 8 s without `ready`, keep the splash, because the existing `bootError` screen already handles failures once the session check ends. The splash never hides an error state: `Gate` shows `ErrorState` underneath, and the splash exits when `bootError` is reached.
6. Plays **once per cold start**. It does not play again when the app comes back from the background, after sign-out, or when the project changes. Sign-out keeps its current behaviour (the sign-in screen).
7. Notification taps that open the app cold (M4) still go to their screen: the splash covers the wait but never blocks navigation or swallows a tap target. Touches are blocked only while it is visible, which is at most about 1.5 s.
8. Keep the status bar light (`style="light"`) from the first frame.

`useAppShield` (the app-switcher privacy shield) must keep working: the splash is not shown when the app returns from the background, only on a cold start.

## S4 · Copy and brand check

- No new strings. The splash has no text, and the lockup's accessibility label is unchanged. (The generic "App name" key stays on sign-in.)
- Dark theme only. Roles used: `page` (background) and `ink` (lockup, through `<YanLogo>`).
- Brand QA from the skill: only palette colours; logo at least 96 pt (it is 220); clear space of 2X around the lockup (the hairline sits outside it, at 24 pt, which is more than 2X at this size; verify it with `measurements.json`); no exclamation marks; no banned phrase.

## Done when

- [ ] A cold start on iOS shows the lockup on Void from the first frame, and the animation continues from that picture with no flash and no jump.
- [ ] On Android 12+ and on an older Android the splash looks right and has no white frame (report with screenshots).
- [ ] The animation runs on the native thread: the JS thread can be busy with the session check and it still plays smoothly.
- [ ] With Reduce Motion on, nothing moves and the app still opens correctly.
- [ ] It plays once per cold start and never on return from the background.
- [ ] A signed-in user lands on their screen; a signed-out user lands on sign-in; a boot error shows the error screen with the splash gone.
- [ ] It looks right at 375 × 667, at 360 × 800, on a tablet in both orientations and on a folded phone, with 200% text.
- [ ] `pnpm verify` and `pnpm bundle` pass in `app/`.

## Tests

- **Unit:** every `splashMotion` duration is at most `motion.maxMs`; the splash width constant is shared by `app.json` handling and the component; the exit waits for both `ready` and the end of step 3; Reduce Motion skips the movement.
- **Component:** `AnimatedSplash` with `ready` false stays mounted; with `ready` true it calls `onDone` once, not twice; the touch layer is gone after `onDone`.
- **Lint:** no colour literal, no `left` / `right`, no hard-coded string in the new files (the existing app checks).
- **On a real phone** (an iPhone and an Android 12+ phone, release build, because a dev build has its own launch screen): record a screen capture of a cold start, one on a slow start (airplane mode on, session check pending), and one with Reduce Motion on. Attach them to the PR.

## Dependencies

M1 (fonts, splash gate) and M2 (session boot) are done and are what this changes. It touches `src/app/_layout.tsx`, which M10 does not, so S1 to S6 of [M10](M10-mobile-ui-alignment.md) and this spec can be built in either order. No api work, no contract change, no migration.

## Out of scope

- A video or Lottie splash, a looping animation, or any sound or haptic.
- The Convergence on the splash.
- A light splash or a theme choice (dark only, as everywhere in the app).
- Changing the app icon (M1 owns it).
- A "What's new" or onboarding screen after the splash.
- Changing the platform's launch screen for the web portal: web has none.

## Questions for Vansh

1. **Tagline.** Should "One is more." appear under the lockup on the splash? The guide allows it alone on a surface, but M0d lists only the lockup. This spec leaves it out. If yes, it goes in Sora Light, `inkMuted`, below the hairline, and fades in at step 3.
2. **"Powered by SHARKX".** **Decided 2026-12-26 (Vansh): yes.** A small plain text label at the bottom of the splash (above the home indicator), fading in with the lockup. Not a logo.
3. **Length.** **Decided 2026-12-26 (Vansh): longer, so the movement can be seen.** The entrance stays 400 ms, then the hairline's bright stretch sweeps start to end (900 ms a pass, an ambient loop outside the 250 ms step limit) while the splash holds 1.8 s, leaving after about 2.4 s on a fast start. Reduce Motion: no sweep, a static line. Original text: the animation is about 400 ms and the splash never waits longer than that on purpose. Is that enough "brand moment", or should it hold up to 1.2 s? Anything longer than the app's real load time is a delay the person pays on every launch, so we recommend not.
