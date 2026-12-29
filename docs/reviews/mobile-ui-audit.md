# Mobile UI and UX audit (YAN CRM phone app)

**Date:** 2026-12-29 · **Baseline UI:** worktree `E:\SHARKS-ui-audit` at `d1d776bd` · **How viewed:** Expo web build at `E:\yan-ui-audit-preview` with invented mock API on `127.0.0.1:4010` (not production). **M24** on `app-changes` was read in full ([spec](../specs/M24-mobile-ui-polish-theme-and-editing.md), [report](M24-report.md)); findings below **exclude what M24 already fixes** unless noted as insufficient.

**Skills and sources used:** `skills/yan-crm-brand-guidelines/SKILL.md` and `assets/tokens.json` (full read); `docs/specs/M13-mobile-menu-and-shared-rules.md`, `docs/mobile/mockups.html`, `docs/reviews/M23-report.md`. No separate “dataviz” skill in this session. WCAG 2.2 AA, [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/), and [Material 3](https://m3.material.io/) were used as general references (not re-quoted line by line). Competitor inspiration from public marketing/docs only: [HubSpot Mobile](https://www.hubspot.com/products/mobile), [Pipedrive](https://www.pipedrive.com/en/features/mobile-apps), [Linear](https://linear.app/docs), [WhatsApp Business](https://business.whatsapp.com/), [Stripe Dashboard mobile](https://stripe.com/docs/dashboard/mobile) — patterns only, no copied UI.

---

## 1. Summary and scores

The app is **functionally broad** (tabs + deep menu cover agency and client workflows) and **brand-faithful**, but the audited build still reads as a **dense dark dashboard ported to a phone**: tall KPI tiles, mono uppercase labels, and many **second-step actions** (menu → screen, lead → no chat) that add taps and doubt. M24 addresses a large slice of visual polish (light default, compact stats, sentence-case labels, settings, lead edit/delete, connector cards); what remains is mostly **flow wiring**, **touch affordance**, and **recovery paths** when something is broken or empty.

| Dimension | Score (1–10) | Reason |
|---|---|---|
| Clean look | **6** | Strong palette and card rhythm, but pre-M24 stat cards and label style feel busy; connection rows waste vertical space (orphan “h” line). |
| Ease of use | **6** | Core tabs are obvious; daily “act on this lead now” paths need extra taps and muted contact actions on the lead page. |
| Consistency | **7** | Tabs, cards, chips, and sheets share one system; outliers are task detail (label-only cards) and integration subtitles wrapping. |
| Premium feel | **5** | Functional rather than calm: little motion hierarchy, passive error/recovery on connections, sign-in primary action can sit below the fold. |

**After M24 ships (not re-scored here):** expect clean look and consistency closer to **8** on a phone; ease and premium still depend on chat/lead links and connection repair flows.

---

## 2. Top 10 changes (biggest difference first)

M24 items (theme, stats, caps, menu icon, lead edit, connector layout) are **omitted** on purpose.

1. **Lead detail → Open chat / Message** when WhatsApp is active or awaiting reply — today only prose state (`lead/[id].tsx` ~148–154). *High · Medium effort · Fault.*  
2. **Make phone and email look tappable on the lead page** — `PersonBlock` uses `linked={Boolean(title)}` so lines render muted without `title` (`person-block.tsx` ~46–52). *High · Small · Fault.*  
3. **Inbox / Connections “broken” banner → in-app destination** (Integrations or Connections row), not only “fix on the web portal” (`inbox.json` banner strings + `AttentionNotice`). *High · Small · Fault (product constraint acknowledged).*  
4. **Sign-in: keep Continue visible on short viewports** — primary sits in `Screen` `footer` while dev bypass fills the body (`sign-in.tsx` ~77–88). *Medium · Small · Fault for dev builds; check production layout on phone.*  
5. **Leads status chips: never truncate “Not qualified”** at 360–390 — horizontal chip row + `numberOfLines={1}` on chips (`(tabs)/leads.tsx`, `chip.tsx`). M24 thickens selected border; ensure **label** still readable at 200% text. *Medium · Small · Fault if truncation remains on device.*  
6. **Pipeline lead cards: tighten subtitle/time wrapping** — “Last le… / h” orphan line on connector-style subtitles (`connections-390.png`, `integrations-390.png`). *Medium · Small · Fault.*  
7. **Tasks: clearer complete control** — radio circle reads as “select” not “done”; long titles truncate (`tasks-390.png`). *Medium · Medium · Taste + fault.*  
8. **Export sheet: privacy copy must not clip** — warning paragraph truncated at 390 (`export-sheet-390.png`, `export-sheet.tsx`). *Medium · Small · Fault.*  
9. **Overview timezone / updated line** — move to Settings per M24 S4; until then, line competes with first KPIs (`overview-390.png`). *Low on branch with M24 · Small · Agree with M24.*  
10. **Client marking flow: surface Mark on lead list or swipe** — client must open lead then sheet; competitors expose qualify on list. *Medium · Large · Missing feature (list in §9).*  

---

## 3. Findings per screen (and sheets)

**Legend:** Impact H/M/L · Effort S/M/L · Type F fault / T taste. **Pictures** in [`mobile-ui-audit/`](mobile-ui-audit/). Routes match `app/src/app` at `d1d776bd`. Staff unless noted. Browser widths **360** and **390** unless stated.

### Tabs and hub

| Screen | 3s clarity | Main finding | I/E/T | Picture |
|---|---|---|---|---|
| `sign-in.tsx` | Yes | Continue in footer; dev bypass pushes it below fold on short web viewport | M/S/F | `signin-390.png` |
| `(tabs)/overview.tsx` | Yes | KPI block tall; needs-attention cards good but stats dominate first screen | M/S/T | `overview-390.png`, `overview-360.png` |
| `(tabs)/leads.tsx` | Yes | Search placeholder long; chip row truncates; export/filter icons cramped at 360 | M/S/F | `leads-390.png` |
| `lead/[id].tsx` | Yes | No chat CTA; WhatsApp state text only; contact lines look inactive | H/M/F | `lead-390.png` |
| `(tabs)/inbox.tsx` | Yes | Health banner passive (web-only copy); chat rows otherwise clear | H/S/F | `inbox-390.png` |
| `chat/[id].tsx` | Yes | Lead bar + Open lead good; outbound meta busy | L/S/T | `chat-390.png` |
| `(tabs)/tasks.tsx` | Yes | Overdue truncation; complete affordance weak | M/M/F | `tasks-390.png` |
| `task/[id].tsx` | Partial | Uppercase mono field labels; title truncates though space exists | M/S/T | `task-detail-390.png` |
| `more.tsx` | Yes | Account + project switch nested — dense header | L/S/T | `menu-390.png` |

### Workspace (menu)

| Screen | 3s clarity | Main finding | I/E/T | Picture |
|---|---|---|---|---|
| `contacts.tsx` | Yes | Same card language as leads; muted secondary lines | L/S/T | `contacts-390.png` |
| `contact/[id].tsx` | Yes (staff) | Not re-captured in empty API mode; profile parity with web assumed OK | — | *check on phone* |
| `pipeline.tsx` | Yes | Large cards, low throughput; Move to clear | M/M/T | `pipeline-390.png` |
| `reports.tsx` | Yes | Pre-M24 stat grid; range chips OK | L/S/T | `reports-390-v2.png` |

### Setup and agency

| Screen | 3s clarity | Main finding | I/E/T | Picture |
|---|---|---|---|---|
| `integrations/index.tsx` | Yes | Status chips strong; website subtitle wraps badly | M/S/F | `integrations-390.png` |
| `integrations/[platform].tsx` | Partial | Not screenshotted; M23 notes web-only reconnect copy | M/S/T | *code* |
| `connections.tsx` | Yes | Segment “All conn…” truncates; orphan time line | M/S/F | `connections-390.png` |
| `settings/index.tsx` | Yes | Long subtitles clip (conversion feedback) | M/S/F | `settings-390.png` |
| `settings/*` subpages | Partial | Not all six sub-screens captured | — | *check on phone* |
| `clients.tsx` | Yes | Agency stat cards + long client name wraps (good) but busy top | M/M/T | `clients-390.png` |
| `team.tsx` | Yes | Clear list; “Signs in with password” low contrast | L/S/T | `team-390.png` |
| `audit.tsx` | Yes | Sparse in little data; mono “TODAY” | L/S/T | `audit-390.png` |

### Sheets and modals (sample)

| Sheet | Main finding | I/E/T | Picture |
|---|---|---|---|
| `lead-filters.tsx` | Chips readable; footer actions not in capture | L/S/T | `lead-filters-390.png` |
| `lead-mark.tsx`, `lead-assign.tsx`, `lead-note.tsx` | Not captured; M23 covers save/guard patterns | — | *code + phone* |
| `pipeline-move.tsx` | Not captured | — | *phone* |
| `reports-filters.tsx`, `reports-range.tsx`, `reports-sort.tsx` | Not captured | — | *phone* |
| `export-sheet.tsx` | Legal copy clips at width | M/S/F | `export-sheet-390.png` |

### Client user (mock `role=client`)

| Screen | Main finding | Picture |
|---|---|---|
| `(tabs)/overview.tsx` | Same KPI layout as staff where API allows; error state tested | `client-overview-390.png` (error), `client-overview-full-390.png` |
| `(tabs)/leads.tsx` | Marking path not fully re-walked in browser | *reuse `leads-390.png` pattern* |
| `(tabs)/inbox.tsx`, `chat/[id].tsx` | Not re-shot for client; menu omits agency rows by design | *check on phone* |

### States captured

| State | Screen | Picture |
|---|---|---|
| API error | Overview (client session) | `client-overview-390.png` |
| Full / long names | Clients list | `clients-390.png` |
| Empty | API set to `empty` — lists did not refresh without remount in web session | *note: use pull-to-refresh on phone* |
| Slow / loading | `slow` mode not isolated in capture | *check on phone* |
| Offline | Not simulated (would need browser offline + sign-in) | *check on phone* |
| 200% text | Not reliable in Expo web; M24 R1-5 fixes chip/stage truncation in native tests | *check on phone* |
| RTL | Expo web did not apply locale RTL for this run | *check on phone with AR catalog* |

### Daily tasks — tap counts and doubt moments

Counts are **staff on audited build**, using tab bar when possible; menu = **Open menu → row** (2 taps).

| Task | Steps (taps) | Doubt moments |
|---|---|---|
| Open a new lead and call | Overview → Needs attention **or** Leads tab → row → **phone line looks muted** (3–4) | “Can I tap the number?” PersonBlock styling; no explicit Call button |
| Mark lead SQL/MQL | Leads → lead → **⋯ / mark sheet** (3+) | Mark entry not on list; client users need lead open |
| Move in pipeline | Menu → Pipeline → **Move to** → stage (4+) | Stage tabs scroll; card height limits scanning |
| Find contact | Menu → Contacts → row (3) | OK |
| Switch client project | Menu → project chip in header card (2–3) | Switcher buried inside profile card |
| Answer chat | Inbox → row (2) | OK; broken connection banner offers no tap target |
| Finish task | Tasks → circle on row (2) | Control looks like radio; success toast pattern (M23 fixed confusion) |
| Fix broken connection | Menu → Integrations **or** Connections → row (3+) | **No in-app repair** for Meta/Google; WhatsApp may differ — “fix on web” only |

**Client:** Sign-in (dev: **Continue as client**) → Overview (1) · Mark lead: Leads → lead → mark (3) · Chat: Inbox → thread (2). Doubt: same muted phone on lead; fewer menu rows — good.

---

## 4. Cross-app patterns (fix once)

| Pattern | Where | Fix |
|---|---|---|
| Subtitle + time wrapping | Integrations, Connections, Website form | Single line clamp + full string on accessibility; avoid orphan token (`… 6 h`) |
| Passive health banner | Inbox, Connections | Tappable row → Integrations/Connections filter |
| Muted `PersonBlock` when header has name | Lead detail, similar | Always `linked` for phone/email, or accent icon buttons |
| Mono uppercase field labels | Task detail, parts of cards | M24 sentence-case labels — apply to task detail cards too |
| Horizontal chip filters | Leads, Pipeline, Reports | Allow two-line chip at 200% or abbreviate with full a11y label |
| Primary action in `footer` vs tall body | Sign-in, some forms | Keep one primary visible without scroll on 640pt height |

---

## 5. Premium details (≤10, brand-safe)

1. Subtle press scale on list cards (already partially present — extend to chips).  
2. Haptic on task complete and message send — **check on phone**.  
3. Skeleton loaders matching card radius 20, not full-screen flash.  
4. Inbox unread: bold title + dot (verify after M24 badge colour).  
5. Spectrum primary only on Send / Save — keep secondaries outline (chat composer already OK).  
6. Project monogram in tab header when single project selected.  
7. Chart “one sentence” summary on Overview (M10) — keep visible without scroll.  
8. Consistent 12px gap between cards (M24 spacing scale).  
9. Empty states with one verb-led CTA (“Import leads”, “Connect WhatsApp”).  
10. Smooth sheet open with height tied to content (M24 S5) — avoid 90% void on short sheets.

---

## 6. Before / after sketches (five screens)

### Overview

**Before (audited):** tall 5-tile KPI wall, TIME ZONE line, wide caps labels.  
**After (M24 + this audit):**

```
[Overview]     [≡]                [Overview]     [≡]
[Project ▼]

Leads, 30 d  28    New today  3   ← compact 2-col stats, no colour bars
First reply  22m   MQL rate   73%

Needs attention ─────────────────
[3 Waiting for reply →] [2 Overdue tasks →]

Leads by source (single column, aligned bars)
```

### Lead detail

**Before:** name + status; muted phone; “Awaiting reply” text.  
**After:**

```
Amira Saleh                    [MQL ▼]
[ Message ]  [Call]            ← spectrum = one primary (Message if WA thread)

Contact
📞 +971 50 …   (accent link)
✉  amira@…     (accent link)
WhatsApp · Thread open
```

### Leads tab

**Before:** `Search name, phone or email` + clipped `Not qual…` chip.  
**After:**

```
[ Search leads          ] [⌕] [⎙]
[All] [New] [MQL] [SQL] [Not qualified]  ← wrap or shorter placeholder “Search”
```

### Sign-in

**Before:** logo, fields, dev buttons, Continue below fold.  
**After:**

```
[YAN logo]
Email / Password
[ Continue ]          ← footer pinned
Dev tools collapsed in dev only
```

### Chat

**Before:** Lead bar + Open lead; composer Send OK.  
**After:**

```
← Amira · Front desk     [Open lead]
── messages ──
Composer: [········] [Send]   ← single spectrum
(Optional: mark read on focus — phone)
```

---

## 7. M24 — agreement, gaps, disagreements

**Agree:** Light default on phone, compact stats, sentence-case labels, settings home for theme/timezone/updated, lead edit/delete, connector card layout, client icon parity, chip border visibility in light.

**Does not go far enough (still recommend):**

- **Lead ↔ chat** — S8 adds edit/delete but not navigation when WhatsApp state is known (`lead/[id].tsx`).  
- **PersonBlock affordance** on lead — not in M24 card table.  
- **Task editing** — explicitly out of D5; daily staff task still view-only on phone.  
- **Inbox banner** — S6 improves WhatsApp card but not **actionable recovery** from inbox banner.  
- **Task detail** labels — S2 card pass lists task page but audited build still uses legacy label styling.  
- **Export sheet copy layout** — not mentioned; clipping still visible in preview.  

**Disagree / decide carefully:**

- **Light default for agency staff** who live in web dark: acceptable if toggle is ≤2 taps in Settings (M24 S4) — monitor adoption.  
- **Sheets “max 90%”** vs content-height — S5 intent is right; ensure filters sheet still pins actions when keyboard open (M24 R1-1 fixed Android).  
- **No delete chat (D5)** — correct for product scope; still hurts premium “control” feel — document as accepted.  

---

## 8. Check on a real phone, gaps, skills

**Must check on device:** touch targets with thumb reach; keyboard covering fields; Android nav bar theme (M24 R1-2); iOS Dynamic Type 200%; RTL with AR strings; pull-to-refresh; WhatsApp media picker; push deep links; scroll performance 1000+ leads; light theme glare outdoors; haptics.

**Could not see in this run:** most `settings/*` sub-screens, setup wizard (`setup-*`), support tickets, import flow UI, `project-picker`, many sheets; empty/offline after API mode switch without cold start; reliable RTL/200% on Expo web.

**Expo web caveat:** React DOM nesting warning (`<h1>` nested) appeared in dev overlay — **not audited as product UI**; native build may differ.

**Skills not available:** separate dataviz skill; full WCAG audit tool — relied on brand skill + visual inspection.

---

## 9. Suggested parts for a next spec (build order, no ID)

1. **Lead and contact comms affordances** — Message/Open chat, tappable phone/email styling, deep link from notification to chat.  
2. **Connection recovery UX** — from Inbox banner and Connections card to the right integration screen with status.  
3. **Task row interaction** — checkbox metaphor, inline complete, optional snooze (if product allows).  
4. **Empty and error states pass** — every list with API `empty`/`error` copy + CTA; verify after mode switch.  
5. **Sheet and form footer audit** — export/legal text wrap, sign-in viewport, website form (M23 items).  
6. **Client qualify faster** — mark from list or lead card (parity with HubSpot-style mobile qualify).  
7. **AR/FR layout freeze prep** — RTL snapshots on device for tabs, chips, sheets.

---

## What is already good (keep)

- Four-tab hub maps to daily work; client menu correctly hides agency noise.  
- Chat lead bar (+ Open lead) mirrors web mental model.  
- Spectrum Send in composer respects one-primary rule.  
- Project switcher and role in menu header are honest.  
- Pipeline **Move to** is explicit and hard to mis-tap.  
- Reports range chips and export entry on Leads are discoverable.  
- Mock-driven review matched M23 method; no production data used.

---

## Picture index

| File | Subject |
|---|---|
| `signin-390.png` | Sign-in |
| `overview-390.png`, `overview-360.png`, `overview-390-mid.png`, `overview-390-bottom.png` | Overview |
| `leads-390.png`, `leads-error-390.png` | Leads |
| `lead-390.png` | Lead detail |
| `inbox-390.png` | Inbox |
| `chat-390.png`, `chat-390-fullpage.png` | Chat |
| `tasks-390.png`, `task-detail-390.png` | Tasks |
| `menu-390.png` | Menu |
| `contacts-390.png`, `pipeline-390.png`, `reports-390-v2.png` | Workspace |
| `integrations-390.png`, `connections-390.png`, `settings-390.png` | Setup |
| `clients-390.png`, `team-390.png`, `audit-390.png` | Agency |
| `lead-filters-390.png`, `export-sheet-390.png` | Sheets |
| `client-overview-390.png`, `client-overview-full-390.png` | Client states |

*(32 PNGs total in folder; not every route has a unique capture — see table notes.)*