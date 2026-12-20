# R13 · Overview: revamp of the UI and UX

Owner: B (John) · web first; api only for the additive fields named below · Release: none (UI revision asked for by the owner on 2026-12-21) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: F13a (no new feature)

Part of a set of four UI revisions: R11 Pipeline, R12 Settings tab, R13 Overview, R14 Reports. Read `skills/yan-crm-brand-guidelines/SKILL.md` first.

## Goal

The Overview gives a quick, detailed picture of the client's leads: the numbers that matter, a trend, where leads come from, what each stage holds and which leads need a person now, with tables for detail. It reads well on a phone.

## Today

- `web/src/app/[locale]/(app)/p/[projectId]/overview/page.tsx` renders `web/src/components/reports/overview-screen.tsx` (with `overview-refresh.tsx`, `day-chart.tsx`, `ranked-bars.tsx`, `waiting-card.tsx`).
- Five KPI tiles for staff (Leads 30 days, New today, Median first reply, MQL rate, SQL rate) and a sixth for a client (Waiting for review). A "Leads per day" bar chart and a "Leads by source" ranked list. A client also gets the waiting-for-review table.
- Data: `api/src/modules/reports/overview.ts` and `projection.ts` (client-safe). Contract: `OverviewResponse` in `api/src/contracts/reports.ts` (the web copy is generated).
- Strings: `web/messages/en/reports.json` (`overview.*`).
- The PRD hide list still applies (see the comment on `overview-screen.tsx`): no page title or sub-line, no deltas, no funnel, no Won, no cost per SQL. This spec adds detail as tables and panels inside that list. If the owner wants a hidden item back, that is open question 1.

## Changes

1. **KPI strip (at most 6 tiles).** Same tiles as today. Each gets a small SVG icon, the light Sora numeral, a one-line label and a 7-day sparkline (one series, first colour of `chart-theme.json`). Phone: 2 columns. Tablet: 3. Desktop: 5 or 6 in one row. No deltas (hide list).
2. **Leads per day.** Keep it and fix the clipped bottom edge: axis labels and baseline sit inside the card, with padding that matches the SVG. Add a 7 or 30 day switch (a quiet segmented control). A tap or click on a bar opens that day's leads, as today.
3. **Leads by source.** Keep the ranked bars and add a compact table under them: Source, Leads, MQL, SQL, SQL rate. On a phone the table becomes stacked rows.
4. **Stage snapshot (new panel).** One segmented bar of New, MQL, SQL and Not qualified, with a small table of count and share. Counts only, no funnel arrows (hide list). Each row links to the Leads page filtered by that status.
5. **Recent leads (new table).** The latest 10 leads: name, source, campaign name, status chip, received (relative time). A row opens the lead. **View all leads** is a quiet link, not a primary. Phone: stacked cards.
6. **Needs attention (staff).** Two counters with links: new leads waiting longer than the first-reply target, and overdue tasks. A client keeps the existing **Waiting for review** table, and for a client the Spectrum primary stays **Review leads**.
7. **Layout.** Phone: one column, in this order: KPI tiles, Waiting (client) or Needs attention (staff), Leads per day, Stage snapshot, Leads by source, Recent leads. Tablet: two columns for the panels. Desktop (1100 px and up): the chart takes 2 of 3 columns, source and stage snapshot take 1 of 3, tables use the full width. Gaps are 12 px on phone and 16 px from the rail breakpoint.
8. **Freshness.** A quiet "Updated {time}" label and the existing refresh. Numbers and days use the client's own time zone, shown once as a chip.
9. **States.** Skeletons match the final layout (`overview/loading.tsx`). A client with no leads sees one friendly empty state. Each panel has its own empty line, never a blank card.
10. **Visual rules.** Role utilities only, panels radius 20, controls radius 14, Indigo table headers with mono caps labels, charts with at most 5 series and colours only from `chart-theme.json`, SVG icons at 1.5 stroke, 3 px focus ring, one Spectrum primary.

## Staff and client

- Staff (super admin, manager): all panels and the Needs attention counters.
- Client user: the same panels without owner or per-manager data. Recent leads shows no owner, notes or events. The api picks the shape (`view: 'staff' | 'client'`), and every new field is added to the client projection in `projection.ts` only where it is client-safe.

## New strings (`web/messages/en/reports.json`, under `overview`)

`range.7` "7 days", `range.30` "30 days", `rangeLabel` "Chart range", `updated` "Updated {time}", `stage.title` "Leads by stage", `stage.caption` "Where leads are now", `stage.share` "{share} of leads", `recent.title` "Recent leads", `recent.col.name` "Name", `recent.col.source` "Source", `recent.col.campaign` "Campaign", `recent.col.status` "Status", `recent.col.received` "Received", `recent.viewAll` "View all leads", `recent.empty` "No leads yet.", `bySource.table` "Lead quality by source", `attention.title` "Needs attention", `attention.slow` "{n, plural, one {# new lead is} other {# new leads are}} waiting for a first reply", `attention.overdue` "{n, plural, one {# task is} other {# tasks are}} overdue", `empty.client` "Your leads will appear here." English only for now; AR and FR come at the D18 batch.

## Acceptance criteria

- [x] At most 6 KPI tiles. No deltas, funnel, Won or cost per SQL.
- [x] The Leads per day chart is fully visible (axis and baseline inside the card) at 360, 768 and 1280 px.
- [x] All new tables stack as cards on a phone, with no sideways page scroll and touch targets of at least 44 px.
- [x] RTL: logical classes only; charts and sparklines mirror; numbers use the locale format.
- [x] Accessibility: every chart has a text table alternative (as `day-chart.tsx` does), colour is never the only signal, the focus ring is visible, table headers are scoped.
- [x] A client user never sees an owner, a note or a per-manager number (checked in the api projection test).
- [x] Copy review: grammar, sentence case, plurals correct for 0, 1 and many, no emoji.
- [x] No hex colours, no new dependency, one Spectrum primary per view.

## Tests

Update `web/src/components/reports/charts.test.tsx` for the clipped-chart case and the 7 or 30 day switch. Add tests for the Recent leads table and its stacked cards, the stage snapshot counts, empty states, and a client projection that hides owner fields (`api/src/modules/reports/overview.test.ts`). One Playwright path at 390 px: open the Overview, switch the range, open a lead from Recent leads.

## API or contract changes

Additive only, in `api/src/contracts/reports.ts`. Make it a separate `contracts:` commit, run `node scripts/sync-contracts.mjs`, and tell Alex before pushing. New fields: `byStatus` counts, `recent` (up to 10 leads with name, source, campaign name, status and creation time), a 7 or 30 day choice for `perDay`, and for staff the `attention` counts. `recent.campaign` depends on the campaign-name fix in R14. If a field is not wanted, its panel is dropped, not faked.

## Out of scope

Deltas and funnel (hide list), cost data, forecasts, more than six KPIs, per-manager league tables, saved views, AR and FR strings before D18.

## Open questions

1. Is the PRD hide list (no deltas, no funnel) still wanted, or may the Overview show a change against the previous period, as Reports does?
2. Should Recent leads be shown to clients, or to staff only?
