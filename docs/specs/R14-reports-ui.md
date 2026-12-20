# R14 · Reports: revamp, PDF export and campaign names

Owner: B (John) · web plus additive api and contract fields · Release: none (UI revision asked for by the owner on 2026-12-21) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: F13b (no new feature)

Part of a set of four UI revisions: R11 Pipeline, R12 Settings tab, R13 Overview, R14 Reports. Read `skills/yan-crm-brand-guidelines/SKILL.md` first.

## Goal

Reports shows more metrics and more ways to cut them, names every campaign by its name, never clips a chart, and can be saved as a PDF.

## Today

- `web/src/app/[locale]/(app)/p/[projectId]/reports/page.tsx` (filters in the address: `range`, `from`, `to`, `source`, `status`, `campaign`) renders `web/src/components/reports/reports-screen.tsx` with `report-filters.tsx`, `report-charts.tsx` (`HourBars`, `StatusMix`), `day-chart.tsx` and `ranked-bars.tsx`.
- Six KPI tiles, a "What stands out" card of generated sentences, leads per day, status mix, leads by platform, leads by hour, then the By source and By campaign tables.
- Data: `api/src/modules/reports/breakdown.ts` and `projection.ts`. Contract: `reportsBreakdown` in `api/src/contracts/reports.ts` (`byCampaign[].campaign` is the string stored in `leads.campaign`).
- Export today: `web/src/app/api/export/[kind]/route.ts` serves the leads CSV only.
- Strings: `web/messages/en/reports.json` (`breakdown.*`). Reports hold no owner or per-manager data for any role today.

## Findings behind the owner's notes

- **Campaign shows an ID.** `leads.campaign` holds whatever the source sent. Meta sends `campaign_name` (`api/src/modules/integrations/meta/graph.ts`). TikTok sends the name, or the ID when there is no name (`tiktok/process.ts`). Google stores only `campaign_id` (`google/service.ts`), so Google leads show a number. The report prints the stored value.
- **Clipped charts.** The chart wrappers use a fixed block size and the SVG overflows its box at the bottom (`day-chart.tsx`: `blockSize: heightPx + 28`; `HourBars` in `report-charts.tsx`).

## Changes

### 1. Campaign name, not ID

- Show a campaign name wherever a campaign appears: the By campaign table, the Campaign filter, Recent leads (R13) and the CSV.
- Where the name comes from, in order: the name sent with the lead; a stored name for that ID (see API changes); a readable fallback "Campaign ending in 4821" (last four characters of the ID) with the full ID in a tooltip. A raw long number is never the main label.
- A value that is only digits is treated as an ID for display.

### 2. Remove "What stands out"

Remove the card, the `notes` code in `reports-screen.tsx` and the `notes.title` and `note.*` strings. Its content moves into real metrics: the change against the previous period becomes a tile caption and a column, top source and top campaign become ranked tables, and the peak hour stays in the hours chart caption.

### 3. More metrics and dimensions

- **KPI strip (at most 6):** Leads, MQL, SQL, Not qualified, MQL rate and SQL rate. Each has a caption "{pct} vs previous {days} days" (arrow icon and neutral roles, never colour alone). On a phone the tiles go two per row.
- **Dimension table** (one panel with a segmented control: Source, Campaign, Owner, Status). Columns: Leads, Share, MQL, SQL, Not qualified, MQL rate, SQL rate, Median first reply and Change against the previous period. Every column header sorts. The top 10 rows show, with **Show all** for the rest.
- **Owner** is for staff only, because reports hold no owner data today. A client sees Source, Campaign and Status. This is open question 2.
- **Status funnel:** one horizontal bar of New, MQL, SQL and Not qualified with counts and shares (replaces the status mix, same data, clearer).
- **Response time:** median and 90th percentile first reply, and a small distribution (under 5 minutes, 5 to 30 minutes, 30 minutes to 2 hours, over 2 hours). It uses the same data as the Overview's median first reply.
- **Trend:** leads per day (clip fixed) with a dashed previous-period line (2 series).
- **When leads arrive:** the hours chart (clip fixed) and a weekday chart (7 bars).
- **Source and campaign tables** stay as drill-down tables that link to the Leads page.
- Charts have at most 5 series, colours from `chart-theme.json`, and each has a text table alternative.

### 4. Fix clipped charts

Give every chart wrapper padding for its axis labels, size the SVG with `viewBox` and `preserveAspectRatio`, and set the wrapper height from the chart height plus its label band instead of a fixed `blockSize`. Check the last bar and the baseline at 360, 768 and 1280 px, in dark theme, in RTL and in print.

### 5. Export as PDF

A PDF library would be a new dependency, and the rules forbid that without approval. **The no-dependency option below is a proposal; the owner chooses.**

- **Option A (recommended):** an **Export** menu with **Download PDF** and **Download CSV**. **Download PDF** opens the browser print dialog on a print view (`window.print()`), where the person chooses "Save as PDF". A `@media print` stylesheet gives a light, ink-friendly layout: the YAN CRM logo through `<YanLogo>`, client name, date range and filters, the KPI table, all tables, and each chart with its text table. Filters, buttons and the rail are hidden. Page breaks never cut a chart or a table row. A4 and Letter. No dependency, no server work.
- **Option B:** a server-made PDF through a library (new dependency) or a headless browser (new service). Not proposed. It needs the owner's approval and a decision on cost.
- The PDF holds only what the person can see on screen (same role projection). The file name is `<client-slug>-report-<from>-<to>`.
- **Download PDF** is a secondary button in the **Export** menu. The view has no other primary button, so the menu button is the Spectrum primary.
- A CSV for reports reuses the existing export route with a new `kind` (`reports`); its columns follow the visible table. This is open question 3.

### 6. Layout and filters

- Phone: filters under one **Filters** button (drawer), KPI tiles two per row, panels in one column, tables as stacked cards. Tablet: two columns. Desktop (1100 px and up): the chart takes 2 of 3 columns, the side panel 1 of 3, tables use the full width.
- The date range tabs (7, 15, 30, 90, custom) stay in the address. The custom range uses the locale date input and a clear error ("Choose both dates.").
- A sticky header shows the active range and **Export** while scrolling on phone and tablet.

## Staff and client

- Staff (super admin, manager): every panel, and the Owner dimension if approved.
- Client user: the same report without Owner, and without notes, events or per-manager data. `projection.ts` stays the single place that decides this, and every new field is added there on purpose, never by default.
- The PDF and CSV follow the same role as the screen.

## New strings (`web/messages/en/reports.json`, under `breakdown`)

`export.title` "Export", `export.pdf` "Download PDF", `export.csv` "Download CSV", `export.printTitle` "Report for {client}", `export.printRange` "{from} to {to}", `vsPrevious.change` "{pct} vs previous {days} days", `vsPrevious.same` "Same as previous {days} days", `vsPrevious.none` "No previous period", `dim.source` "Source", `dim.campaign` "Campaign", `dim.owner` "Owner", `dim.status` "Status", `col.share` "Share", `col.medianReply` "Median first reply", `col.change` "Change", `showAll` "Show all", `showLess` "Show less", `response.title` "Response time", `response.median` "Median", `response.p90` "90th percentile", `response.bucket.fast` "Under 5 minutes", `response.bucket.quick` "5 to 30 minutes", `response.bucket.slow` "30 minutes to 2 hours", `response.bucket.late` "Over 2 hours", `weekday.title` "Leads by weekday", `campaign.unnamed` "Campaign ending in {tail}", `filters.open` "Filters", `filters.customError` "Choose both dates." Remove `notes.title` and every `note.*`. English only for now; AR and FR come at the D18 batch.

## Acceptance criteria

- [x] The By campaign table and the Campaign filter show names. A lead with only an ID shows "Campaign ending in ####" with the ID in a tooltip. No raw ID is used as a label.
- [x] "What stands out", its code and its strings are gone.
- [x] The new metrics and dimension tabs work with every filter. The previous-period caption is correct: a zero previous period gives "No previous period", never a divide-by-zero or "Infinity%".
- [ ] No chart is clipped at the bottom at 360, 768 and 1280 px, in dark theme, in RTL and in print.
- [ ] **Download PDF** prints a clean, readable report with logo, client, range and filters, no cut charts or rows, and no app chrome (checked in Chrome and Safari print preview).
- [ ] Phone: filters in a drawer, tables stack, touch targets at least 44 px, no sideways page scroll.
- [ ] RTL: logical classes only (`ms-`, `ps-`, `start-`, `text-start`); charts and tables mirror; numbers and dates use the locale format.
- [ ] Accessibility: charts have text alternatives, sortable headers announce state with `aria-sort`, status is never shown by colour alone, the focus ring is visible.
- [x] A client user never sees Owner or per-manager data on screen, in the PDF or in the CSV.
- [ ] Copy review: grammar, sentence case, plurals for 0, 1 and many, no emoji. One Spectrum primary, no new colours, no new dependency.

## Tests

- api: `breakdown.test.ts` for the new aggregates (owner, status, weekday, response buckets, empty windows, a zero previous period) and for campaign name resolution; a projection test that the client shape has no owner field.
- web: `charts.test.tsx` for the clip fix (wrapper height includes the label band); new tests for the dimension tabs and sorting, the previous-period caption, the print class hooks and the campaign fallback label.
- One Playwright path: open Reports at 390 px, change the range, switch the dimension, and open the print view (assert the app chrome is hidden under `emulateMedia({ media: 'print' })`).

## API or contract changes (flag for Alex)

Additive only. Make it a separate `contracts:` commit, run `node scripts/sync-contracts.mjs`, and tell Alex before pushing, because the integrations are his.

- `reportsBreakdown`: add `byOwner` (staff only), `byWeekday`, `response` (median, p90, buckets), a fuller `previous` (add Not qualified), and `byCampaign[].campaignName` next to `campaignId`.
- Campaign names: when ingest only has an ID (Google today; TikTok or Meta when the name is missing), resolve a name once and store it. Suggested shape: a small tenant table `campaign_names(project_id, source, campaign_id, name)`, filled at ingest when the source provides a name and read by the report. Whether Google can supply names depends on the Google Ads connection. If it cannot, the readable fallback above is the result. This touches Alex's integration modules, so he decides the approach.
- Every new tenant table declares its `client_access` (ARCHITECTURE section 4).
- Optional `kind=reports` on the CSV export route.

## Out of scope

A PDF library or server rendering (needs approval), scheduled or emailed reports, saved report views, cost, ROAS or revenue, custom metrics, forecasts, AR and FR strings before D18.

## Open questions

1. PDF: is the browser print route (Option A) acceptable, or does the owner want a generated file and so a new dependency (Option B)?
2. Owner dimension: staff only, or left out because reports are aggregate by design? Are response time and weekday wanted for clients too?
3. Should Reports also get a CSV download, and may Google campaign names be fetched from the Google Ads connection?
