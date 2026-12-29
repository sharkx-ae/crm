---
name: yan-crm-brand-guidelines
description: YAN CRM brand and portal UI rules ("One is more."): palette, gradients, type (Sora, Manrope, JetBrains Mono), logo and clear space, glass-on-Void interface language, dark and light role tokens, contrast floor, voice. Read before any UI, email or public-page work on the portal once the R3 rebrand is adopted. Not for SHARKX's own documents (use sharkx-brand-guidelines).
license: Proprietary - YAN CRM brand team
metadata:
  version: "1.0-draft"
  source: docs/brand/yan-crm/YAN-CRM-Brand-Guidelines.pdf (December 2026, v1.0)
  spec: docs/specs/R3-yan-crm-rebrand.md
  status: "In use for the portal since R3 P3 to P8. Dark theme is the default (decision D2, 2026-12-10); CLAUDE.md points at this skill."
---

# YAN CRM brand system (portal)

Name: **YAN CRM** (space, uppercase in running text). Tagline: **One is more.** (sentence case, full stop, never extended, never next to another headline). Operator: SHARKX L.L.C FZ. Endorsement: plain text label "Powered by SHARKX" in the label style (decision D4); no SHARKX logo on YAN surfaces.

This skill governs the **portal** (web and emails). It does not govern the platform apps (Meta, Google, TikTok, LinkedIn, Snapchat keep the SHARKX CRM name) or SHARKX's own documents.

Files: `assets/tokens.json` (every colour, role, type and radius value; the tests read it) · `assets/chart-theme.json` · `assets/logos/` (derived by `web/scripts/make-yan-logos.mjs`) · `references/guidelines-digest.md` (the full guide digest) · portal code: `web/src/app/yan-theme.css`, `web/src/components/brand/*`.

## Golden rules

1. **Palette only:** Yan Indigo `#292B6F`, Deep Void `#07081F`, Signal Blue `#5B6CFF`, Ultra Violet `#A07CF8`, Pulse Rose `#F287B7`, Ember `#E0526E`, Mist `#E6E5FF`, Pure White `#FFFEFF`. Do not invent colours. The only derived values are the role colours in `tokens.json` (`roles`), each contrast-tested.
2. **Mostly dark, a little light.** Void 45, Indigo 25, Mist 15, light gradient 10, Ember 5. One glowing thing per surface.
3. **Gradients:** only Spectrum `#5B6CFF → #A07CF8 → #F287B7` (90deg), Depth and Daylight, always cool to warm, never reversed, never more than three stops. **One Spectrum button per view.** Spectrum is also the one line in a chart and the active state of an icon.
4. **Primary button label is Deep Void**, not white (decision D3): white on the Spectrum stops measures 4.15, 3.10 and 2.34, below the 4.5 floor; Void measures 4.73, 6.33 and 8.39. Sentence case, trailing arrow when the action moves forward, radius 14.
5. **Panels** are glass on Void (White 6% over Void, 1px White 10% border), radius **20**. Controls and buttons radius **14**. Icons: 24 grid, 1.5 stroke, round joins, one colour.
6. **Type:** Sora (display, titles, numerals; 300, 400, 600), Manrope (interface and paragraphs; 400, 500, 700), JetBrains Mono (labels, codes, metrics; 400, 500). **A mono label is always uppercase with +16 to 20% tracking** (`yan-label` utility). That is the web. **The phone app uses sentence-case labels** (spec M24): Manrope Medium 13 on 18, muted, no capitals and no extra tracking; only abbreviations (MQL, SQL, CSV) are in capitals. The web keeps its labels. Flush left; never justify; never centre long text. Headlines of hero and marketing lines end with a full stop; functional titles, buttons, table headers and errors do not (D10).
7. **Logo:** supplied artwork only, white or Yan Indigo (black for one-colour print only). Never stretch, rotate, recolour, tint, gradient, outline, retype the descriptor, or put it on a busy area. Lockup **at least 96 px wide** (preferred 260); under that use the **monogram Y** (at least 24 px). The monogram is never shown beside the wordmark. Clear space 2X on every side (X = cap height of the CRM descriptor, 73.7 units of the supplied file). Use `<YanLogo>`; it enforces the minimums.
8. **The Convergence** (`<ConvergenceOrbit>`) is the one graphic device: 36 to 96 hairline strokes (1 to 1.5 px) in Spectrum rotating round an empty centre, bleeding off an edge. Sign-in cover and empty states only; never behind a data table. Placeholder until the brand team supplies the official file.
9. **Voice:** clear not clever, warm not casual, confident not loud (no exclamation marks), precise not technical. Short sentences, active verbs, real numbers over adjectives. Never: "Unlock next-gen pipeline visibility!", "synergies", "360°", "omnichannel", "all-in-one", "ultimate", "Click here to learn more now".
10. **Accessibility floor:** text 4.5:1 on its real background (glass included); "big titles only" pairs (White on Blue, Blue on Mist) never under 24 px; focus ring 3 px at least 3:1 against both neighbours; never colour alone.

## Roles (what components use)

Two themes share one set of role names (`tokens.json` → `color.roles`). Components use the role utilities (`bg-role-panel`, `text-role-ink`, ...), never a palette colour directly, so the theme can change without touching a component.

| Role | Dark | Light | Notes |
|---|---|---|---|
| page | Void | Mist | |
| panel | `#16172C` (White 6% over Void) | White | cards, glass |
| raised | Indigo | Mist | selected row, table header, shell |
| line | White 10% | Indigo 14% | borders, hairlines |
| ink / inkMuted | White / `#A3A5CC` | Indigo / `#5A5B8E` | |
| link | Violet | Indigo (underlined) | Blue only at 24 px and up |
| accent | Rose | Indigo | highlight, active |
| danger | Ember | Ember | **icon, border and dot only**; the message text is ink |
| focus | Rose | Indigo | 3 px, 2 px offset |
| onAccent | Void | Void | label on the Spectrum button |

Decision D2 (2026-12-10): **dark is the portal default** (`<html data-theme="yan-dark">`). The web uses no light screen today; a toggle there is an Extra. **The phone app differs (spec M24): it starts in Light** and offers Dark, both from these roles. The web keeps its Dark start.

## Phone app (spec M24; where it differs from this skill, the phone follows M24)

- Starts in **Light**; the user can choose Dark. The web keeps its Dark start.
- Charts in Light: the quiet bars are Indigo at 55 percent, and the single trend line runs from Blue to Violet, without the Rose end of Spectrum. Both are then at least 3:1 on a White panel. Dark charts are as `chart-theme.json` draws them.
- **Sentence-case labels** (Manrope Medium 13/18). The web keeps its mono caps labels.
- Stat numbers 22/28 Sora Light. Cards: radius 20, 16 inside (12 in a stat card or small tile), 12 between cards and between groups, 24 between sections. The values are in `app/src/theme/theme.ts`.

## Components (built in R3 P3 to P5)

- **Button:** primary = Spectrum + Void label; secondary = 1 px outline in ink, sentence case; ghost. Radius 14. Hover brightens; no uppercase.
- **KPI tile:** Sora Light numeral with a small unit beside it, delta in Blue or Violet on dark (not on glass under 24 px: use Violet), max 6 tiles above the fold.
- **Table:** header row on `raised` with White mono caps labels, hover glass row, tabular numerals.
- **Chips:** New = Mist outline, MQL = Blue, SQL = Violet, Won = Rose, Not qualified = Ember outline. Each keeps its text and a dot.
- **Charts:** `assets/chart-theme.json`; at most five series; direct labels.
- **Success, warning, info:** the guide has none (D8). Success = check icon + Blue dot, warning = Rose dot, danger = Ember dot and icon, always with text.

## Never

Recolour or tint the logo; Ember as text on a light ground (3.7 on White); Rose on Mist, White on Rose, Violet on Mist, Indigo on Void as text; a second Spectrum button in a view; gradients that run warm to cool; the Convergence behind data; Sharp Sans or Sora/Manrope mixed with it; "SHARKX CRM" as the product name in the portal (the platform consoles keep it).

## QA checklist

- [ ] Only palette colours and the role colours of `tokens.json`
- [ ] One Spectrum button per view, Void label
- [ ] Panels 20, controls 14, icons 1.5 stroke
- [ ] Labels in mono caps with tracking; headlines Sora; paragraphs Manrope
- [ ] Logo respects the minimums and clear space; never with the monogram on one surface
- [ ] Contrast tests pass (`pnpm test` in `web`) for both themes
- [ ] No "!" and no banned phrase in the string catalog
- [ ] RTL not required (English only, R2); logical Tailwind properties anyway
