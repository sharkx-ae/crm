# R3 · YAN CRM rebrand of the portal ("YAN CRM, powered by SHARKX")

Owner: B (John) leads the web UI · A (Alex) owns the api email templates and `lib/*` · Vansh decides the open questions · Release: hardening (no new PRD feature)
Tracker: **id not allocated yet.** `R3` follows the `R1` and `R2` precedent (STATUS.md has no `R` ids). Agree the id with Vansh before touching the tracker or STATUS.md. Do not invent an `F` id.
Written 2026-12-10 against `master` at `a2093e5`. Source files: [`docs/brand/yan-crm/`](../brand/yan-crm/README.md) (guidelines PDF and logo, unchanged).
Status: **P0 to P8 built 2026-12-10 (dark theme, D2 decided); nothing committed. P9 (staging QA and the release pull request) is not done.** See section 9a and section 16.

---

## 1 · Goal

The portal is renamed and re-skinned from **SHARKX CRM** to **YAN CRM**, in the brand team's new identity ("One is more."), and says **powered by SHARKX** where an endorsement is shown. A person who signs in, receives an email, or opens the public pages sees YAN CRM.

**Done looks like:** every screen, email and public page of the portal follows the YAN CRM guidelines (name, logo, colour, type, interface language, voice), contrast and accessibility rules still pass, no platform integration behaves differently, and nothing in Meta, Google Cloud, TikTok, LinkedIn or Snapchat has been touched.

## 2 · Scope

### In scope (our portal only)
- **web** (`web/`): design tokens, fonts, logo and icon assets, shell (rail, top bar), auth screens, public home, legal pages' header and wording, every shared UI component, page titles and metadata, favicon and app icons, string catalog (names, tagline, voice), CSV download file names, tests that assert the old name.
- **api** (`api/src/lib/email`): the HTML and text frame of every email, subject lines, display name in "From", footer.
- **docs and rules:** a new YAN brand skill, `CLAUDE.md` UI rules, ARCHITECTURE and PRD wording, the client-facing note, the UAT checklist.

### Out of scope (do not touch; each is a way to break production or a review)
| Thing | Why it stays |
|---|---|
| Meta app, WhatsApp, Lead Ads, Conversions API consoles, app names, icons, review submissions | You said no change. Reviews are pending and compare the app with its website |
| Google Cloud project, OAuth consent screen, Branding, Data Manager | Same. Branding was verified and published against `tech.sharkx.ae` |
| TikTok, LinkedIn and Snapchat apps (names, icons, descriptions, review forms) | Same |
| Domains `tech.sharkx.ae` and `api.tech.sharkx.ae`, every redirect URI and webhook URL registered on a platform | Changing one breaks sign-in or leads. The guide's `yancrm.com` is a **marketing** domain; moving the portal to it is a separate project (see D7) |
| Cookie names `sharkx_session`, `sharkx_device` (`__Host-` in production) | Renaming logs every person out |
| The customer-embedded form snippet `web/public/forms.js` and its attributes `sharkx_hp`, `data-sharkx-hp`, `data-sharkx-bound`; the matching server constant in `api/src/modules/integrations/website/service.ts` | Clients already embed it. A rename would silently break their forms |
| `CRM_NAME = 'SharkX CRM'` in `api/src/modules/conversion/meta-capi.ts` | It is sent to Meta with conversion events. Changing it changes data on Meta's side |
| Database names, schema, env var names, Railway service names, repo names, route paths | Internal; no gain, real risk |
| The sending domain and its DNS records | Changing it needs Resend and DNS work (only the display name changes, D12) |
| The SHARKX agency skill `skills/sharkx-brand-guidelines` and the go-live PDFs and run book | They describe the SHARKX apps on the platforms, which keep the SHARKX CRM name |
| Photography, ads, stationery, social, the iPhone app | The guide covers them; this portal has none of them. Note for later in section 14 |

## 3 · What the guidelines say (full digest, nothing left out)

Method: I read every page of `YAN-CRM-Brand-Guidelines.pdf` (22 pages, December 2026, version 1.0) from its text layer, and looked at the rendered pages 6 to 16 and 18 to 21 (logo, colour, type, device, interface, website, app icon). Pages 1 to 5, 17 and 22 were read from the text layer only. The PDF text is partly scrambled by its layered design, so every number below was cross-checked on the rendered page. Nothing here is guessed; anything I derived is marked **derived**.

### 3.1 Brand (pages 3 to 5)
- **Name:** YAN CRM. Written with a space, uppercase in running text. On an iPhone the name under the icon is "YAN CRM", never "Yan" or "YanCRM" (p21).
- **Tagline:** **One is more.** Sentence case, always three words, always with the full stop. Never translated loosely, never extended ("One is so much more"), never used as a headline on the same surface as another headline (p5).
- **Manifesto:** "Work scattered itself... YAN CRM takes the opposite position. One place for every person, every deal, every conversation. When everything converges, everyone sees further." (p3).
- **Essence (p4):** Purpose (give people one clear view), Vision (a working world where insight is never lost between a customer and a tool), Mission (bring conversations, tools and work into one intelligent place), Promise ("One is more."). Four values: **Singular** (one source, one view, one way in; remove before add), **Clear** (every deal visible, every status obvious, every word plain), **Human** (people first; the software serves the relationship), **Forward** (built for what is next; calm confidence, never hype).
- **Voice (p5):** clear not clever; warm not casual; confident not loud (no exclamation marks); precise not technical (name the outcome, not the feature list). Short sentences, active verbs, real numbers over adjectives.
  - We say: "See every deal clearly." "Put people first." "From first contact to close." "One place for your whole team." "Discover YAN CRM".
  - We don't say: "Unlock next-gen pipeline visibility!" "Leverage customer-centric synergies." "An end-to-end 360° omnichannel solution." "The ultimate all-in-one super app." "Click here to learn more now".

### 3.2 Logo (pages 6 to 10)
- **Primary logo:** the wordmark **yan** (drawn, one continuous stroke weight) with **CRM** set wide beneath as a descriptor. "Always use the supplied artwork." Pure White on Yan Indigo is the primary version (p6).
- **Construction (p7):** unit **X = cap height of the CRM descriptor**. Clear space **2X on every side**, free of type, image edges and other logos. Height to width of the full lockup **1 : 2.18**. Gap between wordmark and descriptor about **0.7X**.
- **Six versions (p8):** A primary (white on Yan Indigo), B dark digital (white on Deep Void), C light (Yan Indigo on Mist), D spectrum (white on the Spectrum gradient), E on image (white on a calm image area), F one-colour print (black, print only). **The logo is only ever Pure White or Yan Indigo** (black only for one-colour print). It never takes a gradient, a tint or an accent colour; colour lives in the ground behind it.
- **Monogram and size (p9):** the **Y** stands alone where the full lockup cannot (app icons, avatars, favicons, embossing). It is **never paired with the wordmark on the same surface**. Lockup: preferred at least **260 px**, minimum **96 px** wide (25 mm); below that the descriptor closes up, so switch to the monogram. Monogram minimum **24 px** (8 mm). Placement: anchor to a corner of the layout margin, **bottom-left by default, top-left on dark product visuals**; centre only when it is the sole subject.
- **Misuse (p10), eight things never to do:** stretch, rotate, recolour, tint or gradient, lose contrast, outline, retype the descriptor, place on busy areas.

### 3.3 Colour (pages 11 to 13)
Eight core colours. Indigo and Void hold the brand; Blue, Violet and Rose are light sources ("they glow, connect and point"); Mist and White give it air.

| # | Name | Role in the guide | HEX | RGB | CMYK |
|---|---|---|---|---|---|
| 01 | **Yan Indigo** | Brand ground, logo | `#292B6F` | 41 43 111 | 63 61 0 56 |
| 02 | **Deep Void** | Digital ground | `#07081F` | 7 8 31 | 77 74 0 88 |
| 03 | **Signal Blue** | Links, data, start | `#5B6CFF` | 91 108 255 | 64 58 0 0 |
| 04 | **Ultra Violet** | Transition, depth | `#A07CF8` | 160 124 248 | 35 50 0 3 |
| 05 | **Pulse Rose** | Highlight, finish | `#F287B7` | 242 135 183 | 0 44 24 5 |
| 06 | **Ember** | Alert, rare accent | `#E0526E` | 224 82 110 | 0 63 51 12 |
| 07 | **Mist** | Light ground | `#E6E5FF` | 230 229 255 | 10 10 0 0 |
| 08 | **Pure White** | Logo, text | `#FFFEFF` | 255 254 255 | 0 0 0 0 |

- **Gradients (p12):** always cool to warm, Signal Blue to Pulse Rose, left to right or along a line. Never reversed, never more than three stops.
  - **Spectrum:** `#5B6CFF → #A07CF8 → #F287B7`, 90°.
  - **Depth:** `#07081F → #292B6F → #5B6CFF`, 135°.
  - **Daylight:** `#FFFEFF → #E6E5FF → #C9BDF7`, 160°.
- **Proportion (p12):** "mostly dark, a little light": **Void 45 · Indigo 25 · Mist 15 · Light (the gradient) 10 · Ember 5**. "One glowing thing per surface is the whole idea."
- **Text on colour (p13), with the guide's own WCAG ratios** (I recomputed all of them; they match):
  - **Any text:** White on Indigo 12.5 · White on Void 19.6 · Indigo on Mist 10.2 · Indigo on White 12.5.
  - **Any text on dark, big titles only on Blue and Mist:** Rose on Void 8.4 · Violet on Void 6.3 · White on Blue 4.1 (big titles only) · Blue on Mist 3.4 (big titles only). "Big titles" means 24 px and larger.
  - **Never for text:** Rose on Mist 1.9 · White on Rose 2.3 · Violet on Mist 2.5 · Indigo on Void 1.6.
  - 4.5 is the minimum for paragraphs.

### 3.4 Typography (pages 14 and 15)
| Role | Family | Weights | Use |
|---|---|---|---|
| Display | **Sora** | Light 300, Regular 400, Semibold 600 | Headlines, numerals, the tagline |
| Text | **Manrope** | 400, 500, 700 | Paragraphs, interface copy, captions; "calm and highly legible at 14 to 20 px" |
| Data | **JetBrains Mono** | 400, 500 | Labels, codes, metrics, metadata. **Always uppercase with +16 to 20% tracking when used as a label** |

All three are open source (SIL OFL), free for commercial use. Hierarchy ("one voice per level"): **Display** Sora 600, 120 px, 100% leading, tracking -4%; **Headline** Sora 600, 60 / 104%, -3.5%; **Title** Sora 400, 32 / 120%, -2%; **Body** Manrope 400, 18 / 158%, 0; **Label** JetBrains Mono 400, 13 / 140%, +18%, caps. Tight tracking on large sizes, generous leading on small. **Headlines end with a full stop.** Set flush left; never justify; never centre long text.

### 3.5 Visual language (pages 16 to 18)
- **The Convergence (p16):** the signature graphic. Repeated hairline strokes rotating around one calm point. Three forms: **A Orbit** (hero), **B Horizon** (arcs), **C Focus** (rays to one point). Stroke **hairline, 1 to 1.5 px, Spectrum gradient**; **36 to 96** repeats, even rotation; **centre always empty** (only the logo or one message may sit in it); **bleed off at least one edge**.
- **Imagery (p17):** lit from one palette (cool indigo shadow, soft violet fill, a trace of rose). Do: single subject, generous negative space, natural expression, low camera angle, gradient ground. Don't: stock handshakes, crowded offices, warm orange grading, hard flash, cut-outs with drop shadows. Three families: people, product (interface as light on dark glass), form (sculpted 3D convergence).
- **Interface language (p18), "glass, glow, one line":** product graphics are simplified, never screenshots. **Translucent panels on Void, soft 20 px corners, and a single Spectrum line** that carries the story left to right.
  - **Buttons:** primary (Spectrum gradient, sentence case, with an arrow) and secondary (outline, sentence case), **radius 14**.
  - **Icons:** 24 px grid, **1.5 stroke, round joins**, outlined and geometric, corners cut or rounded like the wordmark. One colour; **Spectrum only for the active state**.
  - **Metric tile:** a large light-weight Sora numeral with a small unit beside it, and a delta in Signal Blue or Violet ("128 deals +18.4%").
  - Cards on the kanban sample use three accent dots: Blue, Violet, Rose.

### 3.6 Applications (pages 19 to 22)
- **Campaign and stationery (p19):** one headline, one image idea, one logo. Social 4:5 at 1080 × 1350; business card 85 × 55 mm; app icon 1024 px.
- **Website (p20):** Void ground, one Convergence form, one headline, one action. Domain always written **yancrm.com** (lowercase, no "www", no "https://"). Hero: tagline **or** one benefit line, **never both**. **One Spectrum button per view.** Mobile: same order; the monogram replaces nothing, keep the full logo.
- **iPhone app icon (p21):** the monogram alone, white Y on Yan Indigo, no wordmark, no tagline, **no gradient behind the default icon**. Master 1024 × 1024, square, no transparency (iOS applies the corner mask); Y at **48% of icon width**, optically centred; mark inside the dashed box, never past the outer keyline. Variants: Default, Dark, Tinted (follow the system), Campaign (optional, launches only). Export sizes: 1024, 180, 120, 87, 80, 60.
- **Back cover (p22):** "Use the supplied artwork. When unsure, ask the brand team."

### 3.7 What the supplied logo file is (analysed, not just opened)
- `YAN-CRM-logo.svg` is 1920 × 1080 with **two fills only**: `#292b6f` (a full-bleed rectangle) and `#fffeff` (the artwork, 6 paths: three letters Y, A, N and three letters C, R, M). Illustrator 29.0.1 export.
- It carries the background, so it **cannot be dropped onto a Void or Mist surface as is**. The transparent, tight-cropped and one-colour versions the guide shows (versions B, C, F) are not supplied.
- Measured from the paths: the full lockup is about 1233 × 566 units, which gives **1 : 2.18** as the guide says. The CRM descriptor is about 74 units tall, so **X ≈ 74 units** and the clear space **2X ≈ 147 units** (about 13% of the lockup height on each side, 26% of its height added in total). Use this as a unit-test oracle (section 10).
- No **monogram** file is supplied, although the guide shows one. The Y is the first of the six paths.

## 4 · Where the portal stands today (read off the code)

| Area | Today | Where |
|---|---|---|
| Brand | SHARKX Red `#e70101` + SHARKX Black `#1c0f0f` on light canvases, Sharp Sans, uppercase outline buttons with radius 5, no gradients, no dark theme, red table headers, red primary CTA | `web/src/app/globals.css`, `skills/sharkx-brand-guidelines`, `CLAUDE.md` "UI follows..." |
| Tokens | `@theme` block of `--color-sx-*`; **109 files** use `bg-/text-/border-/ring-sx-*` utilities, **632 uses** in total. `tokens.test.ts` fails if a colour in `globals.css` is not in the SHARKX `tokens.json` | `web/src/lib/design/tokens.test.ts` |
| Light only | `color-scheme: light` in `globals.css`; status panel forces `[color-scheme:light]` | `globals.css`, `components/auth/status-panel.tsx` |
| Fonts | Sharp Sans (3 files in `public/fonts`), GE Flow (Arabic, still licensed and not delivered). CSP is `font-src 'self'`, so fonts must be self-hosted | `app/fonts.css`, `lib/security.ts` |
| Logo | Six PNGs in `public/brand` (red lockups, icon, trimmed wordmark); trimmed by `scripts/trim-logo.mjs` | rail, auth cover, public home, legal header |
| Shell | Rail 72 px collapsed, 248 px open; brand row **56 px** (`--top-h`); icon 32 px, wordmark 26 px tall (147 wide) | `components/shell/rail.tsx` |
| Auth | Split screen: red cover with logo, tagline **and** description, footer line; white form column | `app/[locale]/(auth)/layout.tsx` |
| Name | "SHARKX CRM" in `<title>`; "Welcome to SHARKX CRM", "SharkX CRM" in invite copy; 155 hits in 51 web files and 61 in 29 api files (many are comments, tests or internal names) | grep |
| Email | Red header band with the word SHARKX, red button radius 12, "-- SharkX" signature, subjects "... SharkX CRM ...", Arial fallback | `api/src/lib/email/templates/*` |
| Languages | English only (R2); AR and FR catalogs exist behind a flag | `R2` spec |
| Public pages | Home and legal pages show the red SHARKX logo; the controller named in the privacy policy is SHARKX L.L.C FZ | `components/home`, `components/legal`, `messages/en/legal.json` (35 hits) |

## 5 · Gap analysis: the new brand against what we have

| # | The new guide says | The portal / our rules say today | Consequence |
|---|---|---|---|
| G1 | Dark-first ("mostly dark": Void 45, Indigo 25); product UI is glass on Void | Light canvases only; **"no dark theme"** is a written rule in `CLAUDE.md` and in the SHARKX skill | Biggest decision (D2). `CLAUDE.md` must change |
| G2 | Gradients allowed (Spectrum, Depth, Daylight), one glowing thing per surface | "No gradients" | Rule change; Spectrum only on the primary CTA, one line, one hero word |
| G3 | Blue, violet, rose palette | SHARKX skill lists "AI purple/neon palettes" under **Never** | The SHARKX skill must not govern this portal any more (new skill, section 9) |
| G4 | Buttons radius **14**, sentence case, primary is the Spectrum gradient | Radius 5, uppercase, 1px ink outline, hover fills ink | Rewrite `Button` |
| G5 | Panels radius **20** | Cards 16, tiles 20, fields 10 | Align card radius to 20 |
| G6 | Sora / Manrope / JetBrains Mono | Sharp Sans | New font files, new `@font-face`, new tokens |
| G7 | Logo lockup minimum **96 px** wide, clear space **2X**; monogram min 24 px | Rail wordmark is 147 × 26 px (the new lockup at 26 px tall would be only **57 px** wide, under the minimum) | The brand row must grow (D4, section 7.3) |
| G8 | Tagline **or** one benefit line, never both | Auth cover shows both | Choose one |
| G9 | Headline ends with a full stop | Page titles have none | Marketing and hero text only (D10) |
| G10 | Label font is JetBrains Mono, caps, +16 to 20% tracking | Labels are Sharp Sans 13 px medium | New `label` token |
| G11 | Metric tile: light Sora numeral + small unit + blue delta | KPI tiles: Sharp Sans 22 px figure | Rewrite `Kpi` |
| G12 | Alert colour **Ember** only as a rare accent | Error is `#b91c1c`, success `#0a7c42`, warning `#ff691e` | The guide has **no success or warning colour** (D8) |
| G13 | Charts: a single Spectrum line | `chart-theme.json` of the SHARKX skill, red first series | New chart theme (section 7.7) |
| G14 | Icons 24 grid, 1.5 stroke, round joins, Spectrum only for active | `ui/icons.tsx` custom set | Audit stroke width and joins |
| G15 | Domain written `yancrm.com` | Portal lives on `tech.sharkx.ae` | Out of scope (D7) |
| G16 | "Powered by SHARKX" | **No co-brand rule in the guide** | Ask the brand team (D4) |

## 6 · Risks and findings (read these before anything is built)

**F1 · The platform reviews compare names.** Google verified the Branding of the consent screen on `tech.sharkx.ae` under the name "SHARKX CRM". Meta App Review (WhatsApp and Lead Ads) is pending and checks the app against its website, its privacy policy and the app name. TikTok, LinkedIn and Snap approvals are not yet done and read the website too. If the public pages (home, privacy, terms) say "YAN CRM" while every console says "SHARKX CRM", a reviewer can read that as a different product and reject or delay. **Mitigation (recommended, D1):** change the signed-in portal, emails and sign-in screens first; change the public pages **after** the reviews that matter are approved, **or** change them together with an explicit bridging sentence: "YAN CRM is the portal operated by SHARKX L.L.C FZ. It appears on Meta, Google, TikTok, LinkedIn and Snapchat as SHARKX CRM." This sentence also protects Limited Use and the controller identity. The consoles are not touched either way.

**F2 · The guide's own primary button fails its own contrast rule.** The Spectrum button shows white text. By the guide's table, White on Signal Blue is **4.1 : 1 (big titles only)** and White on Pulse Rose is **2.3 : 1 (never for text)**. I measured white text on the three gradient stops: Blue 4.15, Violet 3.10, Rose 2.34. A 14 to 16 px button label fails WCAG AA (4.5) everywhere. **Void text on the same stops measures Blue 4.73, Violet 6.33, Rose 8.39: all pass.** Proposal (D3): primary button label in **Deep Void**. If the brand team insists on white, the label must be at least 24 px, which a button cannot be. This needs the brand team's written answer.

**F3 · Fine print on blue.** Signal Blue on Void is 4.73 : 1, but on a glass panel (Void plus 6 to 8% white) it falls to 4.2 to 4.0. Links on panels must use Violet (5.4 to 5.9) or Rose, or Blue only at 24 px and above.

**F4 · Ember on light grounds fails.** Ember on White is 3.73, on Mist 3.04. Error **text** must not be Ember on light surfaces. On Void it is 5.27 (passes), on a glass panel 4.5 to 4.9 (borderline). Rule: error text is White or Mist; Ember is the icon, border and dot (D8).

**F5 · No co-brand lockup.** The guide has nothing for "powered by". Do not invent a combined mark. Interim: a plain text label (D4).

**F6 · Logo, monogram and icon files are incomplete.** Only a full-bleed SVG is supplied. Transparent, indigo, black, monogram, favicon and app-icon files do not exist. Derived files can be made from the supplied paths (section 8.2) but the **monogram is a new artwork** and needs the brand team's approval.

**F7 · Fonts and Arabic.** None of Sora, Manrope or JetBrains Mono has Arabic glyphs, and the guide names no Arabic font. The UI is English only (R2), so this is parked, but the AR flag cannot come back without an Arabic font from the brand team. GE Flow belongs to the SHARKX brand.

**F8 · The Convergence artwork is not supplied.** It is drawn from rules (stroke, count, empty centre, bleed). A generated version is allowed as a placeholder only until the brand team supplies the official file.

**F9 · Email cannot be the website.** Email clients ignore web fonts, many ignore gradients and block remote images by default. The email frame needs solid colours, a safe font stack and a text fallback for the logo (D11).

**F10 · Existing invariants that tests protect.** `tokens.test.ts` ties every colour to the SHARKX `tokens.json`; `hardcoded-strings.test.ts`, `messages.test.ts` and about 20 unit and e2e tests assert "SHARKX" strings; `security.test.ts` and `proxy.test.ts` assert the cookie names. All must be updated on purpose, not weakened.

**F11 · Legal wording is not a styling change.** The privacy policy and terms name the controller (SHARKX L.L.C FZ), list per-platform permissions, and carry Limited Use statements. Only the **product name and the relationship** change; the controller does not. Vansh signs off the wording (D5).

**F12 · One thing the guide gets right for us.** Its contrast table says what is safe, so a unit test can enforce it (section 10).

## 7 · Design system for the portal

Everything here is the **proposal** to build from. Items the guide states are marked (guide); items I derived are marked (derived) and need the brand team's or Vansh's sign-off.

### 7.1 Tokens
Two layers, so the 632 uses of `sx-*` do not all change at once.

1. **Palette (guide):** `--color-yan-indigo #292B6F`, `--color-yan-void #07081F`, `--color-yan-blue #5B6CFF`, `--color-yan-violet #A07CF8`, `--color-yan-rose #F287B7`, `--color-yan-ember #E0526E`, `--color-yan-mist #E6E5FF`, `--color-yan-white #FFFEFF`. Gradients as CSS variables: `--gradient-spectrum`, `--gradient-depth`, `--gradient-daylight` (exact stops and angles from 3.3).
2. **Roles (derived), what components use:** `--color-surface-page`, `-panel`, `-raised`, `-border`, `--color-ink`, `-ink-muted`, `-ink-faint`, `--color-accent`, `--color-link`, `--color-danger`, `--color-focus`. Dark mapping proposal:

| Role | Dark (default, D2-A) | Contrast check |
|---|---|---|
| page | Void `#07081F` | White 19.6 |
| panel (glass) | White 6% over Void = `#16172C`, border White 10% | White 17.5, Mist 14.3 |
| raised, selected row | Indigo `#292B6F` | White 12.5 |
| ink | White `#FFFEFF` | |
| ink-muted | Mist at about 70% (derived, `#A3A5CC`) | on Void 8.3, on panel 7.0 |
| link | Violet `#A07CF8` | on Void 6.3, on panel 5.6 |
| accent / highlight | Rose `#F287B7` | on Void 8.4, on Indigo 5.35 |
| danger | Ember, **icon, border and dot only**; message text White | Ember on Void 5.27 |
| focus ring | Rose, 3 px, 2 px offset | on Void 8.4, on Indigo 5.35 |

The light mapping (D2-B) is the same roles on Mist `#E6E5FF` / White with Indigo ink (12.5 and 10.2), Blue links only at 24 px or with an underline, and danger as Indigo text with an Ember icon.

3. **Old names:** keep `--color-sx-*` as **aliases** of the new roles during the migration so a component can be moved in its own commit, then remove them in the last step. `tokens.test.ts` is re-pointed at the new skill's `tokens.json` (section 9).

### 7.2 Type tokens
`--font-display: Sora`, `--font-sans: Manrope`, `--font-mono: JetBrains Mono`, each with a system fallback stack. App scale (derived from the guide's hierarchy, which is for marketing sizes): page title Sora 600 28 to 32 px, -2%; section title Sora 600 20 px; body Manrope 400 14 to 16 px, 150% leading; label JetBrains Mono 400 or 500, 12 to 13 px, uppercase, +18% tracking; table numerals and metrics Sora (numerals) or JetBrains Mono (codes, ids, times). The marketing Display (120 px) and Headline (60 px) appear only on the public home and the sign-in cover.

### 7.3 Logo use in the app
| Surface | Version | Rule |
|---|---|---|
| Rail, collapsed (72 px) | **Monogram Y**, white on Indigo | at least 24 px; 32 px as today |
| Rail, open | Lockup, **at least 96 px wide** (44 px tall), white on Void or Indigo | 2X clear space ≈ 11.5 px each side, so the brand row is about **68 to 72 px tall**, taller than the 56 px top bar. Decision for John: rail brand row 72 px (square with the collapsed rail) and a separate 56 px top bar |
| Sign-in cover | Lockup, preferred ≥ 260 px, **top-left**, white on Indigo (primary version) | Convergence orbit behind, centre empty |
| Public home, legal header | Lockup white on Void, or Indigo on Mist | bottom-left or top-left, never centred except as sole subject |
| Email | Lockup image (2x PNG, hosted) with the text "YAN CRM" as `alt` and as the fallback | solid Indigo header |
| Favicon, apple-icon | Monogram, white Y on Indigo | no gradient behind the default |
| Never | Monogram and lockup together on one surface; recoloured, outlined, stretched, tinted, gradient, on busy areas | misuse list, p10 |

### 7.4 Components (what changes)
- **Button:** primary = Spectrum gradient, **Void label** (F2), sentence case, trailing arrow where the action moves forward, radius 14, hover brightens. Secondary = 1 px outline, sentence case. Ghost stays. One primary per view (guide: "one Spectrum button per view"). Arabic tracking note stays.
- **Card / panel:** glass on dark (panel role), radius 20, 1 px border at 10% white.
- **Table:** header row Indigo with White JetBrains Mono caps labels (derived; 12.5), row hover glass, numerals tabular. Replaces the red header.
- **Chip / status:** lead stages and states use the palette, never colour alone: each chip keeps its text and a dot. Proposal: New = Mist outline, MQL = Blue, SQL = Violet, Won = Rose, Not qualified = Ember outline. Platform marks (WhatsApp green, LinkedIn blue, Snap yellow, and so on) keep their own third-party colours, as today.
- **KPI tile:** Sora Light numeral, small unit beside it, delta in Blue or Violet (check contrast on glass), max 6 tiles above the fold (existing rule, keep).
- **Inputs, select, tabs, menu, modal, drawer, toast, skeleton:** colours move to the roles; radius 14 for controls, 20 for panels; focus ring Rose 3 px.
- **Icons:** audit `ui/icons.tsx` for 24 grid, 1.5 stroke, round joins; the active state may use the Spectrum gradient stroke.
- **Avatar:** `PROJECT_COLORS` (today `#e70101`, `#1c0f0f`, ...) become palette colours with a text colour chosen by contrast (Void on Blue, Violet, Rose; White on Indigo).
- **Charts:** a single trend line uses Spectrum (as the guide's sample). Multi-series charts, at most 5 series, use Blue, Violet, Rose, Mist and Ember, with direct labels and never colour alone. New `chart-theme.json` in the new skill. Ranked bars: top row Rose or Spectrum, the rest Mist at low opacity.
- **Background device:** the Convergence is allowed on the sign-in cover, the empty states of the home and the public pages. It does **not** appear behind data tables.

### 7.5 Interface rules (voice applied to strings)
- No exclamation marks. Sentence case. Active verbs. Real numbers over adjectives.
- Headline full stop: applies to **marketing and hero lines** (sign-in cover, public home), not to functional page titles, button labels, table headers or error text (D10).
- Never use the guide's "we don't say" phrases. A string audit (section 10) checks the catalog for "!" and for the banned words "synergies", "next-gen", "ultimate", "360°", "omnichannel", "all-in-one".
- Product name in running text: **YAN CRM**. Operator: SHARKX L.L.C FZ. Endorsement: "Powered by SHARKX" (label style).

### 7.6 Motion
The guide's cover mentions "motion of form" but contains no motion rules. Keep the existing sub-250 ms transitions, keep `prefers-reduced-motion` support, add no new motion.

### 7.7 Accessibility floor (non-negotiable, checked by tests)
- Paragraph and label text at least 4.5 : 1 on its actual background, including glass.
- "Big titles only" colours (White on Blue, Blue on Mist) never carry text under 24 px.
- Focus ring at least 3 : 1 against both neighbours; visible on every control.
- No colour-only meaning (status, charts, deltas).
- Touch targets, keyboard order and RTL behaviour stay as they are today.

## 8 · Assets to produce

### 8.1 The new brand skill (docs, so every future UI task reads the right rules)
Create `skills/yan-crm-brand-guidelines/` with: `SKILL.md` (the golden rules from section 3, the role mapping from 7.1, the interpretation decisions D1 to D12), `assets/tokens.json` (palette, gradients, type, radius, spacing), `assets/chart-theme.json`, `assets/logos/` (the derived files below), and a `references/` copy of the PDF text digest. **Keep** `skills/sharkx-brand-guidelines` for SHARKX's own documents. Update `CLAUDE.md` (D9): the "UI follows..." bullet points to the new skill for the portal. `CLAUDE.md` is shared; change it in its own commit and tell John and Alex.

### 8.2 Logo files derived from the supplied SVG
All from `docs/brand/yan-crm/logo/YAN-CRM-logo.svg`, by script (`scripts/make-yan-logos.mjs`, no new dependency; plain Node string and SVG work), never by hand-redrawing:
1. `yan-logo-white.svg`: the six paths, fill `#FFFEFF`, **no background rectangle**, tight `viewBox`.
2. `yan-logo-indigo.svg`: same paths, fill `#292B6F`.
3. `yan-logo-black.svg`: fill black, for one-colour print only.
4. `yan-monogram-white.svg` and `yan-monogram-indigo.svg`: **the first path only** (the Y). **Derived artwork; needs the brand team's approval** before it ships (F6). If they supply an official monogram, use theirs.
5. PNG exports for email and fallbacks, 2x: lockup white on transparent and indigo on transparent.
6. Icons: favicon (monogram, white Y on Indigo, with the Y at about 48% of the width, no transparency for the apple icon), `src/app/icon.png` 512, `src/app/apple-icon.png` 180, and the 1024 master kept in the skill for the future app.
7. An alt text standard: "YAN CRM".
Measured on the supplied file (2026-12-10): x from 343.6 to 1576.3, y from 271.3 to 837.4, so **1232.7 × 566.1 units, ratio 2.178**; the descriptor letters R and M are 73.7 units tall (so X = 73.7, clear space 2X = 147.4). **Measure on the drawn outline, not on the path control points:** the C's control points reach y 853.9 and would give a wrong ratio of 2.12.
Checks (automatic): the tight lockup's width : height is **2.18 ± 0.02**; the CRM descriptor height times 2 gives the clear space the `<YanLogo>` component reserves; fills are only `#FFFEFF`, `#292B6F` or black.

### 8.3 Fonts (self-hosted, no npm dependency)
Download the **woff2** files for Sora (300, 400, 600), Manrope (400, 500, 700) and JetBrains Mono (400, 500) from their official open-source releases (SIL OFL), keep the licence text in `public/fonts/OFL.txt`, subset to Latin and Latin Extended (French names need accents). Use variable-font files if available to keep the count down. `font-display: swap`, preload only Sora 600 and Manrope 400 on the auth screens. `font-src 'self'` stays. Remove Sharp Sans from the portal only in the last step; GE Flow stays in the file, unused, until the Arabic font question is answered (F7). Measure the added transfer on the sign-in screen and keep it under the current Sharp Sans budget plus 40%.

### 8.4 The Convergence
A small `ConvergenceOrbit` component: **N** hairline ellipses (36 to 96, default 72) rotated evenly around one point, 1 to 1.5 px stroke, Spectrum gradient stroke, empty centre, bleeding off at least one edge, `aria-hidden`, no animation. Static SVG, server-rendered. **Placeholder** until the brand team supplies the official artwork (F8). Tests: stroke width, count range, centre radius is empty, and the gradient stops are exactly the Spectrum stops.

## 9 · Decisions needed (Vansh, with the brand team)

| # | Question | Recommendation |
|---|---|---|
| **D1** | When do the **public** pages (home, privacy, terms) become YAN CRM? | Phase them last. Either after the Google and Meta reviews are approved, or at once but with the bridging sentence from F1. Signed-in screens, sign-in, emails first |
| **D2** | Dark (Void) or light (Mist and White) as the app's default? | **A: dark, as the guide shows the product (glass on Void).** B: light with an Indigo shell is the safer fallback and keeps today's table density. Build one real screen in both (leads table and dashboard) and choose by looking, before touching the other 100 files. A user toggle is an Extra, not in this spec |
| **D3** | Primary button label colour on the Spectrum gradient | **Void text** (passes at every stop). Ask the brand team to confirm, because their sample shows white |
| **D4** | "Powered by SHARKX": how is it shown? | Plain text label in the JetBrains Mono label style, at the bottom of the sign-in screen, the open rail, emails and legal pages. No SHARKX logo on YAN surfaces until the brand team gives a co-brand rule |
| **D5** | Legal wording | Product name becomes YAN CRM; controller stays SHARKX L.L.C FZ; add the bridging sentence. Vansh approves the text |
| **D6** | Fonts: which Arabic font, if the language flag ever returns? | Ask the brand team. Parked (R2) |
| **D7** | Does the portal ever move to `yancrm.com`? | Not in this spec. If yes, write a separate spec: it changes every redirect URI, webhook, cookie, legal page and the email domain, and touches all the platform consoles |
| **D8** | Success, warning and info colours | The guide has none. Propose: success is shown as a Mist or White message with a check icon and a Blue dot, warning with a Rose dot, danger with an Ember dot and icon, all with text. If the brand team prefers real green and amber, they must supply them |
| **D9** | `CLAUDE.md` rule change | Replace the SHARKX UI rules for the portal with the YAN ones (new skill); keep SHARKX rules for SHARKX documents. Own commit; tell John and Alex |
| **D10** | Headline full stop | Only for hero and marketing lines |
| **D11** | Email look | Solid Indigo header with the lockup image and a text fallback, white card on a Mist page, **solid Indigo button with white label** (12.5 : 1; email clients drop gradients), system font stack (Arial or Helvetica), footer "Powered by SHARKX" |
| **D12** | Email "From" display name | `YAN CRM <no-reply@...>`: only the display name part of `EMAIL_FROM` (Railway variable, Alex). The domain does not change |
| **D13** | Is the name YAN CRM and the domain yancrm.com owned and cleared? | Confirm before any public use. This spec does not assess trademarks |

## 9a · Decisions recorded (2026-12-10, Vansh)

Vansh accepted the recommendation of every open decision as the written answer: **D1** public pages last (after the reviews, or with the bridging sentence); **D2** build one real screen pair in dark and light, then choose by looking (**chosen: dark**, 2026-12-10); **D3** primary button label is Deep Void; **D4** plain text "Powered by SHARKX" in the label style, no SHARKX logo on YAN surfaces; **D5** product name YAN CRM, controller stays SHARKX L.L.C FZ, bridging sentence added, Vansh approves the legal text; **D8** success, warning and info shown with icon, dot and text, no new colours; **D9** `CLAUDE.md` changes, but **not yet**: Vansh will say when (own commit, then tell John and Alex); **D10** headline full stop on hero and marketing lines only; **D11** email look as proposed; **D12** From display name `YAN CRM`. D6, D7 and D13 stay open as the spec says. Tracker: **no rows** (follows R1 and R2): commit prefix `R3:`, no `track.js`, no STATUS.md change. Scope of this run: **P1 and P2 only**.

## 10 · Work plan

Sizes are rough: S under half a day, M about a day, L two or more days.

| Phase | Work | Owner | Size | Depends on |
|---|---|---|---|---|
| **P0** | Decisions D1 to D5, D8 to D12 answered. Send the "asks" below to the brand team | Vansh | S | |
| **P1** | New skill, `tokens.json`, chart theme, derived logos and icons, fonts, `ConvergenceOrbit`, `<YanLogo>` component; re-point `tokens.test.ts` | John, Vansh signs assets | M | P0 |
| **P2** | One real screen in dark and in light (D2), reviewed by the brand team | John | M | P1 |
| **P3** | `globals.css` roles with `sx-*` aliases; `Button`, `Card`, `Table`, `Chip`, `Kpi`, inputs, tabs, menu, modal, drawer, toast, skeleton, icons, avatar, charts | John | L | P2 |
| **P4** | Brand surfaces: rail and top bar (brand row), sign-in cover, status, error and not-found panels, metadata, favicon, apple icon | John | M | P3 |
| **P5** | Strings: name, tagline, voice audit, "powered by"; CSV file names; update tests | John | M | P3 |
| **P6** | Emails: frame, headings, subjects, text parts, footer, From display name; tests for every template | Alex | M | P0, P1 |
| **P7** | Public home and legal pages (header, copy, bridging sentence) | John, Vansh signs the text | M | D1 |
| **P8** | Docs: `CLAUDE.md`, ARCHITECTURE, PRD naming, `CONTACT-SHARKX.md`, UAT checklist; remove the `sx-*` aliases and Sharp Sans | John, Alex | S | P3 to P7 |
| **P9** | QA, visual review on staging, release PR `master` to `main` | Both | M | all |

Rules while building: `CLAUDE.md` still applies (Biome only, logical Tailwind properties, no new dependency, strings in the catalog, `node scripts/verify.mjs` before every push). One component or surface per commit, message prefix `R3: ...`. Do not edit another dev's module without telling them.

### Asks to the brand team (send these with the spec)
1. Official transparent logo files (white, indigo, black) and the **monogram** as supplied artwork, plus favicon and app-icon exports.
2. The **Convergence** artwork (orbit, horizon, focus) as SVG.
3. A **co-brand rule** for "powered by SHARKX".
4. Written answer on the **primary button label**: white (their sample) or Void (passes contrast).
5. Colours for **success, warning and info**, or confirmation that the palette is meant to cover them.
6. An **Arabic font** and an Arabic wordmark rule, if Arabic returns.
7. Confirmation that the portal may stay on `tech.sharkx.ae` while the website uses `yancrm.com`.
8. Table, form and chart guidance for **dense product screens** (the guide shows only simplified graphics).

## 11 · Acceptance criteria

- [x] D1 to D5 and D8 to D12 are answered in writing and recorded here (section 9a).
- [ ] The new skill, tokens, derived logos, icons and fonts are in the repo; the assets pass the checks in 8.2; the monogram is approved by the brand team.
- [ ] **Brand:** no screen, email, page title or metadata says SHARKX CRM as the product name, except the places in section 2 "out of scope" and the legal bridging sentence.
- [ ] **Logo:** no use below 96 px (lockup) or 24 px (monogram); clear space respected; never both together; only white, indigo, or black for print.
- [ ] **Colour:** only palette colours, gradients only as the three defined, at most three stops, always cool to warm; one Spectrum button per view; a unit test fails if a text and background pair in the token map is below 4.5 (or below 3.0 for large text) or if a "never for text" pair is used for text.
- [ ] **Type:** Sora, Manrope and JetBrains Mono only; labels uppercase mono with +16 to 20% tracking; no Sharp Sans left.
- [ ] **Interface:** panels radius 20, controls and buttons radius 14, icons 1.5 stroke, focus ring visible everywhere.
- [ ] **Voice:** the string audit finds no exclamation marks and none of the banned phrases; the tagline appears only as "One is more."
- [ ] **Accessibility:** automated contrast checks pass for both the default and any alternate theme; keyboard and screen-reader behaviour unchanged.
- [ ] **No integration change:** a diff check shows no change to cookie names, `forms.js` attributes, `CRM_NAME`, redirect URIs, webhook paths, env var names or migrations. Connect and lead delivery tests pass unchanged.
- [ ] **Email:** every template renders text and HTML from the same blocks (existing guarantee), contains no gradient, no web font, and a working text fallback for the logo.
- [ ] `node scripts/verify.mjs --all` passes; Playwright smoke passes on staging; nothing in a console of Meta, Google, TikTok, LinkedIn or Snapchat was edited.
- [ ] `CLAUDE.md`, ARCHITECTURE, PRD naming and the UAT checklist match the new name and rules.

## 12 · Tests

- **Token and contrast tests:** every role pair above, computed from the tokens, with the guide's own table as fixtures (12.5, 19.6, 10.2, 8.4, 6.3, 4.1, 3.4 and the four "never" pairs).
- **Logo asset tests:** aspect 1 : 2.18, only the allowed fills, clear-space unit, minimum sizes enforced by `<YanLogo>` (it refuses to render the lockup under 96 px and swaps to the monogram).
- **Convergence tests:** count 36 to 96, hairline stroke, empty centre, Spectrum stops.
- **String audit:** no "!", no banned phrases, no remaining product-name "SHARKX CRM" or "SharkX CRM" outside the allow-list (cookie names, `forms.js`, `CRM_NAME`, legal bridging sentence).
- **Component tests:** update the existing ones that assert the old name or the old classes; do not delete assertions.
- **Email tests:** each template in text and HTML, subject lines, footer.
- **Playwright:** the sign-in cover, the shell at 1280 and 375 px, a data table and a form, in the chosen theme; reduced-motion; keyboard path through the sign-in.
- **Visual review:** screenshots of ten screens against the guide, signed by the brand team.

## 13 · Rollout and rollback

Work on `master` in small commits (project rule), verify on staging, release by the `master` to `main` pull request. Rollback is a revert of that pull request; the `sx-*` aliases make a partial rollback of one component possible. Because the platform consoles are untouched, there is nothing to roll back outside the repo. Stage the release in two steps if D1 says so: signed-in portal and emails first; public pages later.

## 14 · Out of scope here, and for later
- The iPhone app icon variants, business cards, social formats, campaign imagery and the guide's website at `yancrm.com`.
- A light/dark user toggle; a second theme beyond the default (D2).
- Moving the portal to `yancrm.com` (D7).
- Renaming the platform apps and consoles to YAN CRM (after the reviews, and only by Vansh).
- Arabic and French re-launch (R2) and an Arabic font.

## 15 · File map (what will change, by area)

**web:** `src/app/globals.css`, `src/app/fonts.css`, `public/fonts/*`, `public/brand/*`, `src/app/icon.png`, `src/app/apple-icon.png`, `src/app/[locale]/layout.tsx` (title, description), `src/app/[locale]/(auth)/layout.tsx`, `src/components/shell/{rail,topbar,error-panel,not-found-panel}.tsx`, `src/components/auth/status-panel.tsx`, `src/components/ui/*` (button, card, chip, kpi, table, input, select, tabs, menu, modal, drawer, toast, skeleton, icons, avatar), `src/components/leads/source-badge.tsx`, `src/components/reports/ranked-bars.tsx`, `src/lib/design/{avatar,tokens.test}.ts`, `src/components/home/public-home.tsx`, `src/components/legal/*`, `messages/en/*.json` (auth, common, shell, integrations, legal, conversion, leads, team), `src/lib/csv-template.ts`, `src/app/api/export/[kind]/route.ts` (file names), tests under `tests/e2e` and `src/**/*.test.*`, a new `scripts/make-yan-logos.mjs`.
**api:** `src/lib/email/index.ts` (local From), `src/lib/email/templates/{layout,alert,code,connection-issue,invite,no-reply,reset,task-due}.ts` and their tests, `.env.example` and `.env.production.example` (example From text).
**docs and rules:** `CLAUDE.md`, `skills/yan-crm-brand-guidelines/*` (new), `docs/ARCHITECTURE.md`, `docs/PRD.md` naming, `docs/CONTACT-SHARKX.md`, `docs/UAT-CHECKLIST.md`, `docs/plan-data.js` (once an id is agreed).
**Do not touch:** the list in section 2 "out of scope".

## 16 · Build log

### P1 (built 2026-12-10, in the working tree, not committed)
- **Skill:** `skills/yan-crm-brand-guidelines/` (`SKILL.md`, `assets/tokens.json`, `assets/chart-theme.json`, `assets/logos/`, `references/guidelines-digest.md`). `SHARKX` skill untouched. `CLAUDE.md` untouched (D9, waiting for Vansh).
- **Logos and icons:** `web/scripts/make-yan-logos.mjs` (a copy of the plan's `scripts/make-yan-logos.mjs`, moved into `web/scripts` beside `trim-logo.mjs` because it needs the web app's Playwright) writes the white, indigo and black lockups, the two monograms, `measurements.json`, two 2x lockup PNGs and the 1024, 512 and 180 app icons into the skill folder, and copies the SVGs and PNGs the portal serves to `web/public/brand/`. The monogram is the first path of the supplied file: **derived, needs the brand team's approval (F6).** The icons are **not** copied over `src/app/icon.png` and `apple-icon.png` yet (P4).
- **Measured ratio:** on the drawn outline the lockup is 1232.7 x 569.8 (2.163) because the round C dips about 4 units below the baseline; on the baseline of the flat letters it is 2.178, the guide's 1 : 2.18. Both are kept in `measurements.json`; the viewBox holds the whole outline so nothing is clipped; the test accepts 2.18 plus or minus 0.02.
- **Fonts:** Sora, Manrope and JetBrains Mono as variable woff2, Latin and Latin Extended, in `web/public/fonts` with `OFL.txt`; `web/src/app/yan-fonts.css`. Sharp Sans is still there (removed in P8). No npm dependency added.
- **Theme layer:** `web/src/app/yan-theme.css` (imported from `globals.css`): palette, gradients, two themes of role tokens (`[data-theme="yan-dark"]`, `[data-theme="yan-light"]`), utilities `bg-role-*`, `text-role-*`, `bg-spectrum`, `yan-label`, `yan-focus-ring`. It changes nothing for existing screens.
- **Components:** `<YanLogo>` (refuses a lockup under 96 px, swaps to the monogram, monogram minimum 24 px, 2X clear space), `<ConvergenceOrbit>` (placeholder, 36 to 96 hairlines, empty centre, bleeds, Spectrum through a mask).
- **Tests:** `yan-tokens.test.ts` (CSS against `tokens.json`; every role pair against the 4.5 floor, focus ring 3:1, the guide's own contrast table recomputed, the Void button label, fonts) and `brand.test.tsx` (logo files are the supplied artwork, ratio, sizes, orbit rules). **Deviation:** `tokens.test.ts` is not re-pointed: `globals.css` still holds the SHARKX tokens until P3, so the new test sits beside it.
- **One shared-code change:** `Icon` takes an optional `stroke` (default 1.8, the YAN guide wants 1.5).

### P2 (built 2026-12-10, in the working tree, not committed)
- **Route:** `/yan-preview?theme=dark|light&view=dashboard|leads`, public (`PREVIEW_SEGMENTS` in `lib/security.ts`), **404 in production**, `noindex`. Sample data, built from the role tokens so one markup renders in both themes; the real screens are untouched. Remove the route, `components/yan-preview` and the segment once D2 is decided.
- **Screens:** Overview (five KPI tiles, one Spectrum trend line, ranked source bars with the top row in Spectrum, a waiting-for-review table) and Leads (toolbar, tabs, a twelve-row table with status chips and owners), inside a shell with the Indigo rail (primary logo, 104 px wide with clear space; "Powered by SHARKX" label) and a top bar with the one Spectrum button.
- **Checked:** screenshots at 1440 and 375 px in both themes (no horizontal scroll at 375); the three fonts load; no console errors; `pnpm verify` in `web` passes (typecheck, Biome, logical CSS, hard-coded strings, 1166 tests).
- **What to look at to decide D2:** table density and legibility in the Leads screen, how the KPI numerals read on glass against white, and whether the Void-ground feels right for a tool used all day. The light theme keeps the Indigo rail and Indigo table headers, so it is the "safer fallback" of D2-B.
- **Not done on purpose:** the brand team has not reviewed the screens yet (P2 asks for their review); the monogram and the Convergence are unapproved placeholders; nothing in api, emails, public pages, strings or docs rules has changed.

### D2 decided: dark (2026-12-10). P3 to P8 built, uncommitted
- **Theme:** `<html data-theme="yan-dark">`. The comparison route `/yan-preview` was removed as the spec said (route, components, `PREVIEW_SEGMENTS`, tests). The light roles stay in `yan-theme.css` and `tokens.json`, contrast-tested, with no screen using them.
- **P3 components:** the old SHARKX class names were first aliases of roles, then renamed to the role names everywhere (109 files, 612 uses, one scripted rename) and the aliases deleted. Rebuilt: `Button` (Spectrum primary with a Deep Void label, outline secondary, sentence case, radius 14, optional forward `arrow`), `Card` radius 20 with no drop shadow, `Table` (Indigo header, mono caps labels), `Chip` (New outline, MQL Blue, SQL Violet, Not qualified Ember outline), `Kpi` (mono label, light Sora numeral), Tabs, ribbon keys, avatars (palette colours; clients stored with a SHARKX hex are shown as the palette colour in the same position, `displayColor`), toast, tooltips and steps (Indigo), overlays (`scrim`), ranked bars (Spectrum top row), icons at 1.5 stroke. New roles for this: `hover`, `lineStrong`, `accentSoft`, `accentMid`, `inkFaint`, `scrim`. Status without new colours (D8): Blue dot good, Rose dot warning, Ember bad.
- **P4 surfaces:** rail brand row 72 px (monogram when collapsed, 104 px lockup when open, never both), "Powered by SHARKX" label in the open rail, Indigo sign-in cover with the lockup, one tagline ("One is more.", the description is gone, G8), the orbit with its empty centre and the label, new favicon and apple icon from the skill folder, metadata and page titles.
- **P5 strings:** product name in the auth, shell, common and legal catalogs, CSV file names (`YAN-CRM-Leads-...`, `yan-crm-leads-template.csv`), tests updated on purpose. "SharkX" as the agency (team, contact, staff) is kept; text that tells a person what a platform shows ("Facebook no longer lets SharkX use this Page") is kept.
- **P6 emails (api):** Indigo header with the hosted white lockup (`APP_URL` + `/brand/yan-logo-white@2x.png`, text fallback), Mist page, white card radius 20, solid Indigo button with a white label, system font stack, "Powered by SHARKX" footer, YAN CRM subjects, local From name. New optional `APP_URL` in the email env. **Not done: the production `EMAIL_FROM` display name in Railway (D12) is Alex's variable change;** its examples in `.env.example` files are updated.
- **P7 public pages:** logo, an Indigo hero with the orbit, the product name in the policy and terms text, and the bridging sentence ("YAN CRM is the portal operated by SHARKX L.L.C-FZ. On Meta, Google, TikTok, LinkedIn and Snapchat it appears as SHARKX CRM.") in the privacy policy, the terms and the home page. **D1/F1 still applies: do not release these pages before the Meta and Google reviews are decided, unless Vansh signs the bridging wording.** D13 (is the name cleared) is open.
- **P8 docs and rules:** `CLAUDE.md` (working tree only; it is shared, so commit it on its own and tell John and Alex), ARCHITECTURE, PRD naming, the contact note, the UAT checklist (R3 section), the skill's status, Sharp Sans removed (files and font faces). The legacy SHARKX PNGs stay in `web/public/brand` because the Meta and lead-source guides in `docs/` still show them; `scripts/trim-logo.mjs` is now unused.
- **Integration guard:** no change to cookie names, `forms.js`, `CRM_NAME`, redirect URIs, webhook paths, env var names or migrations (checked on the diff). Platform consoles untouched.
- **API colours:** new clients get a palette colour (`api/src/modules/projects/colors.ts`), the demo seed uses palette colours.

### Follow-ups requested by Vansh (2026-12-12)
- **Sign-in cover:** the lockup is 200 px wide (was 260) and "One is more." sits directly under it as one group; "Powered by SHARKX" stays at the bottom.
- **Theme toggle (was an Extra in §14, built on request):** a sun or moon button before the notification bell in the top bar. The choice is a plain preference cookie \`yan_theme\` (\`dark\` or \`light\`, one year, no personal data). The layout reads it and renders \`<html data-theme>\`, so there is no flash; the button flips the attribute at once and saves the cookie. Dark stays the default. Logos follow the theme (\`ThemedLogo\`: white on dark, Indigo on light); the sign-in cover is always Indigo with the white lockup. New icons \`sun\` and \`moon\`; strings \`shell.theme.*\`.
- **Rows that open the Leads screen:** each "Leads by source" line on the Overview opens Leads filtered to that source (the folded "Other" line stays plain); each source row on Reports opens Leads for that source, each campaign row opens the Leads search for that campaign (the "no campaign" bucket has no target). Rows use \`ClickRow\`, with a real link in the first cell for keyboards.
- **Known, not caused by R3:** the stub api used by the stubbed Playwright suite (\`tests/e2e/support/fake-api.ts\`) crashes on \`GET /reports/breakdown\` since R5, because its fixture lacks the new report columns (\`new\`, \`notQualified\`, \`mqlRate\`, \`sqlRate\`). The stubbed reports tests will fail until the fixture is updated.
