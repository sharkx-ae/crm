# R11 · Pipeline screen: polish and responsiveness

Owner: B (John) · web only (api untouched) · Release: none (UI revision asked for by the owner on 2026-12-21) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: F9 pipeline (no new feature)

Quick spec. Part of a set of four UI revisions: R11 Pipeline, R12 Settings tab, R13 Overview, R14 Reports. Read `skills/yan-crm-brand-guidelines/SKILL.md` before any change.

## Goal

The Pipeline board is clear and easy to use on a phone, a tablet and a desktop, with the right empty states and filters, and it always shows the same leads as the Leads page.

## Already done (not part of this spec)

Leads deleted on the Leads page stayed visible in the **New** column. The cause was that the board was loaded once and never refreshed. The API is correct: deleted leads are hard-deleted. The developer is adding live refresh to the board separately (`REFRESH_MS` and `useEventsRefresh` in `web/src/components/pipeline/board.tsx`). This spec does not repeat that work. The acceptance criteria below only check that it still holds after the polish.

## Today

- `web/src/app/[locale]/(app)/p/[projectId]/pipeline/page.tsx`: `LeadFilters` (with status) above `Board`. Filters live in the address (`from`, `to`, `source`, `status`).
- `web/src/components/pipeline/board.tsx`: one column per stage, drag with pointer or touch by the name, keyboard moves with arrow keys, an optimistic move that is put back if the server refuses it.
- `web/src/components/pipeline/stages-panel.tsx`: the stages editor used by Settings (its look is covered by R12).
- Strings: `web/messages/en/pipeline.json`.

## Changes

1. **Phone (under 640 px).** One column fills the width and the others are reached by a stage switcher: a horizontally scrollable row of stage chips, each with its lead count, above the board. Tapping a chip scrolls its column into view (scroll-snap with logical padding). The current column is announced to screen readers. No sideways page scroll.
2. **Tablet (640 to 1099 px).** Two columns visible, the rest by scroll-snap. The rail may be open, so a column is at least 280 px wide and is never squeezed.
3. **Desktop (1100 px and up).** All stages are visible when they fit. Otherwise the board scrolls sideways inside its own region and the page does not.
4. **Touch drag.** A drag starts only on the grip or the card name after a short press (about 250 ms), so a scroll gesture never moves a card. While a card is carried, the board scrolls at its edge. The grip and every card action are at least 44 by 44 px. A **Move to** menu on every card (Radix menu, works by keyboard and touch) lists the stages, so dragging is never the only way. The existing arrow-key move stays.
5. **Column header.** Stage name and count. Long stage names truncate with a tooltip. Counts use the locale number format.
6. **Cards.** Name, source chip, how long ago (relative, locale aware) and, for staff, the owner avatar. A client user sees no owner (client-safe projection, as today). Phone numbers and message text are not shown on the card.
7. **Empty states.** An empty column shows one quiet line ("No leads in this stage") and, while a card is carried, a drop outline that uses the `focus` role. An empty board uses the shared `EmptyState` ("No leads yet. New leads appear here as soon as they arrive."). When filters hide everything: "No leads match these filters" with a **Clear filters** secondary button.
8. **Filters.** `LeadFilters` collapses under one **Filters** button on phones. It opens a drawer with the same fields and one **Apply** button, which is the view's only Spectrum primary. On tablet and desktop the filters stay inline. The button shows the number of active filters. Filters keep living in the address.
9. **Loading and refresh.** Skeleton columns match the real column widths (`pipeline/loading.tsx`). A refresh never resets the scroll position or interrupts a drag in progress. After a refresh, a lead deleted elsewhere disappears without a page reload.
10. **Visual rules.** Role utilities only (`bg-role-panel`, `text-role-ink`, ...), panels radius 20, controls and cards radius 14, SVG icons at 1.5 stroke, 3 px focus ring, no new colours.

## Staff and client

- Staff (super admin, manager): all columns, owner avatar, drag and **Move to**.
- Client user: the board follows `pipeline` access as today, with no owner, notes or per-manager data.

## New strings (`web/messages/en/pipeline.json`)

`board.stageSwitcher` "Stages", `board.emptyColumn` "No leads in this stage", `board.emptyBoardTitle` "No leads yet", `board.emptyBoardBody` "New leads appear here as soon as they arrive.", `board.noMatch` "No leads match these filters", `board.clearFilters` "Clear filters", `board.moveTo` "Move to", `board.moveToStage` "Move to {stage}", `board.filters` "Filters", `board.filtersActive` "Filters, {n} active", `board.apply` "Apply", `board.countInStage` "{stage}, {n, plural, one {# lead} other {# leads}}". English only for now; AR and FR come at the D18 batch. Sentence case, no emoji.

## Acceptance criteria

- [x] Deleting a lead on the Leads page removes it from the board without a reload (the separate live-refresh fix still works after this spec).
- [ ] 360 px wide: one column, stage chips scroll and snap, no sideways page scroll, every control at least 44 px.
- [ ] 768 px and 1280 px: layouts as described above, with no clipped headers or cards.
- [x] A card moves by touch drag, mouse, arrow keys and **Move to**. A refused move is put back with a translated error toast.
- [x] A refresh during a drag does not drop the card or reset the scroll.
- [x] RTL: columns run right to left, scroll-snap and edge scroll follow it, and only logical classes are used (`ms-`, `ps-`, `start-`, `text-start`; no `ml-`, `pl-`, `left-`).
- [ ] Accessibility: the stage switcher has a label and `aria-current`, a live region announces moves, the focus ring is visible, contrast is checked on the dark theme.
- [x] Copy review: every new string read once for grammar, sentence case and no emoji.
- [x] No hex colours, one Spectrum primary per view, no new dependency.

## Tests

Extend `web/src/components/pipeline/board.test.tsx`: **Move to** moves a card; empty column and empty board render; a filtered-empty board shows **Clear filters**; a refresh with fewer cards removes the card. Add a Playwright path at 390 px: open the pipeline, switch stage by chip, move a card with **Move to**.

## API or contract changes

None. Nothing in `api/src/contracts` changes, so there is nothing to tell Alex.

## Revision 2026-12-25 (owner approved the mockup)

Replaces parts of points 4, 6 and "API or contract changes" above.

- **Card** (order changed the same day, asked for by the admin): the name on top, the source mark with the platform's name and the age below it, then campaign, tinted status pill, owner. No grip: the whole card drags; a finger holds the card for 250 ms first.
- **Delete on every card** (`lead.delete`, staff): the Leads page's own confirmation and action, so the lead leaves the board and the Leads page. **Open lead** moves into the card's menu, above **Move to**.
- **Source filter:** each source shows its platform mark, one source at a time as before. Reports shares the filter, so it gets the marks too.
- **Contract:** `boardCard` gains `source` (the lead's effective source, as on the Leads page) and `createdAt`. Tell Alex before pushing.

## Out of scope

New stage logic (R12 covers the editor's look only), bulk move, a card detail drawer, WhatsApp send, new fields on the card, a list view.

## Open questions

1. Should clients see the pipeline at all? Today's access stays unless the owner says otherwise.
2. Is a touch drag after a 250 ms press acceptable, or should drag work only from a dedicated grip?
