# M18 · Reports, export and lead import in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [F13b](F13b-reports.md), [R14](R14-reports-ui.md), [F4b](F4b-leads-ui.md), [F7](F7-website-csv.md) · Tracker: none

**Requested on 2026-12-27.** Status: draft, not built. S2 and S3 need new packages.

## Goal

A person reads the client project's report on the phone, shares it or the lead list as a file, and imports a lead file someone sent them.

**Who:** everyone, for their own client project: `report.read`, `lead.export`, `integration.manage`. A client user never sees numbers per owner; the api leaves them out.

## S1 · Reports

**Route:** `GET /m/v1/reports/breakdown` with `reportsQuery`. It counts towards the same 60 requests a minute as the Overview.

**`/reports`** (Menu, Workspace), top to bottom:

1. **Range chips:** 7, 15, 30, 90 days, Custom. Opens on 30. Custom asks for both dates, at most 366 days, as days in the client project's time zone.
2. **Filters** button with a count: platform, status, campaign. The campaign list comes from the answer and can be searched.
3. **Totals:** leads, MQL, SQL, Not qualified, MQL rate, SQL rate. At most six tiles, each count with its change from the period before.
4. **Leads per day,** with the period before as a dashed line.
5. **Status funnel.**
6. **Response time:** median, 90th percentile and the four groups.
7. **Leads by platform.**
8. **When leads arrive:** by hour and by weekday.
9. **Breakdown:** chips for Source, Campaign, Owner (staff only) and Status. Cards instead of a table, a "Sort by" sheet, and "Show all" after the first ten.

- Draw the charts with `react-native-svg`, which is already installed. Follow `chart-theme.json`: five series at most.
- Every chart has a one-sentence summary for screen readers and a "Show as table" option. Nothing is readable by colour alone.
- Tapping a bar or a row opens Leads with that filter, where the app's Leads filters support it. Otherwise it is not a button.
- A rate with no leads shows a dash, not 0%. A campaign that is only a number reads "Campaign ending in {tail}".
- Changing a filter keeps the old numbers on screen, dimmed, until the new ones arrive. A late answer never replaces a newer one.

**Done when**
- [ ] For the same range and filters, every number equals the web's, for staff and for a client user. (Api checked: the phone and web answers are equal, `reports-routes.test.ts`. Still to check on a phone: what is drawn.)
- [x] A client user sees no Owner choice, and the answer has no `byOwner`. (`reports-routes.test.ts`, `reports.test.ts`)
- [ ] 90 days of data draws without a visible stutter on a mid-range Android phone.

## S2 · Export

Needs `expo-file-system` and `expo-sharing`.

| File | Where | Data |
|---|---|---|
| Report CSV | Export button on `/reports` | The answer already on screen, no new request |
| Leads CSV | Export button on Leads | `POST /m/v1/leads/export` with the list's filters, up to 2,000 rows at a time until `nextCursor` is empty |

- The app builds the file, as the web's server does. Port `web/src/lib/csv.ts` and `web/src/lib/reports/csv.ts` with their tests, so that both files are the same: columns, order, names, the UTF-8 mark at the start and the file name.
- **Keep the formula guard.** Copy the whole rule of `csv.ts`: a cell that starts with `=`, `+`, `-`, `@`, a tab, a line break, `|` or the wide `＝` gets a leading quote, except a real phone number. A lead's name comes from strangers, and a spreadsheet would run it.
- At most 10,000 leads and 20 exports in 15 minutes. Over the limit: ask for a smaller filter, or say when to try again.
- Show progress with Cancel. Cancelling or failing leaves no file behind.
- Then the system share sheet opens. The person chooses where the file goes.

**The exception to "nothing on the phone"** (M0 decision 5): the file is written to the app's temporary cache only to hand it to the share sheet. Delete it when the sheet closes, at the next start of the app, and on sign-out. Never save it to Files or Photos by ourselves. Before the first export, say once: "The file leaves YAN CRM. Share it only with people who may see these leads."

**PDF stays on the web.** There it is the browser's own "Save as PDF" of the page; the phone has no such page, so it would need another package and a second report layout. The Export sheet offers "Open on the web" beside CSV.

**Done when**
- [ ] The two CSV files equal the web's for the same filters, including a name that starts with `=` and one in Arabic.
- [ ] After sharing, cancelling, failing and force-closing, no export file is left after the next start.
- [ ] Each lead export writes its audit rows, as on the web.

## S3 · Import leads

Needs `expo-document-picker`.

| Route | Notes |
|---|---|
| `POST /m/v1/projects/:projectId/integrations/csv/connect` | The connect route of M16 S2 |
| `POST /m/v1/projects/:projectId/csv-imports` | The file as raw bytes, up to 5 MB; 20 an hour |
| `POST /m/v1/projects/:projectId/csv-imports/:uploadId/start` | Starts it with the chosen columns |
| `GET /m/v1/projects/:projectId/csv-imports/:uploadId` | Progress and result |

**App:** the api client only sends JSON today. Add raw bytes (`application/octet-stream`) and a longer time limit for this one call.

**Api:** `/m/v1` only reads JSON, up to 256 KB. Register the upload route in its own scope with the raw-bytes parser and the 5 MB limit, as `integrations/csv/routes.ts` does, so the other phone routes keep theirs.

1. **Choose a file:** CSV or Excel, from Files, Drive or a mail attachment. Say what works: any columns, but at least an email or a phone.
2. **Check:** the number of rows and the columns found (`suggested`). As on the web, the found columns are used as they are; there is no screen to change them. Other columns stay on each lead as extra fields.
3. **Start import.** This is the only step that adds leads.
4. **Progress:** ask every two seconds while the screen is open. The import runs on the server, so leaving does not stop it.
5. **Result:** "Created {n}, joined {n}, and skipped {n}", then the skipped rows by number.

- Check the size before uploading. The api's reasons become text from `integrations.csv.problem`: password protected, unreadable, too many rows (10,000) or columns (50), and so on.
- The picker's copy of the file is deleted after the upload, also when it fails.
- Never start the same upload twice. If the answer to Start is lost, read the import's state before offering Try again.
- After it is done, Leads reloads.

**Done when**
- [ ] The web's test files give the same result in the app: created, joined and skipped.
- [ ] A 5 MB file uploads on a slow connection, or fails with a clear message and no leads added.
- [ ] Losing the network after Start does not import twice.

## Tests

- Api: parity and coverage; the size limit; a client user of another project gets 404.
- Unit: report maths shared with the web, CSV text, export chunks and cancel, temporary file clean-up.
- Maestro: open Reports, change the range, open a filter.
- By hand: share to Mail, WhatsApp and Files on both phones; import from each.

## Questions for Vansh

1. **May we add `expo-file-system`, `expo-sharing` and `expo-document-picker`?** Recommended: yes for the first two. The third only if clients really receive lead files on their phone; S3 can wait.
2. **Is the temporary file for sharing accepted** as an exception to M0 decision 5? Recommended: yes, with the clean-up above. Without it there is no export.

## Out of scope

PDF in the app, scheduled or emailed reports, saved report views, the import template download, and undoing an import.
