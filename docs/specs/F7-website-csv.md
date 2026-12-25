# F7 · Website forms and CSV import
Owner: B (John) · full stack (web + api + db + tests) · Days 12–12 · Release 2 · Tracker: F7.1, F7.2, F7.3 · PRD: [F7](../PRD.md#f7)

> Ownership changed: B (John) builds this feature end to end, web and api. Where "Files touched" below splits files between A and B, read it as a list of paths only.

## Goal
Any website form and any CSV of old leads land in the CRM through the same lead engine.

## Acceptance criteria
- [ ] One copy-paste snippet; any form posts to `/api/forms/:key`; captures UTM, gclid, fbclid; honeypot, rate limit, origin allowlist.
- [x] CSV and Excel import of any file (.csv, .xlsx, .xls, .ods; first sheet), columns found from headers and values, other columns kept on the lead as extra fields, an email or phone column required, no review step; the 8-column template is an optional download. Dedupe on import, summary (created/merged/skipped), ≤10k rows, 5 MB, 50 columns. (Template since R3; 8 columns `3a13a51`; any file 2026-12-23.)

## Data model / API / job changes
- Per-project form key; `POST /api/forms/[key]` (public, CORS for allowlisted origins) → `ingestLead` (source website).
- Snippet: static script served by the app; reads form fields + UTM/click ids.
- `csv.import` job: parse in memory, map each column to a CSV target (`csvTarget` in `contracts/csv.ts`), run `ingestLead` (source csv) per row, store summary.
- Column → lead (2026-12-23, `applyCsvMapping` in `csv/mapping.ts`):
  - First Name + Last Name are joined into the name; an old-template `Name` column wins when filled.
  - The lead's one phone is Mobile, then Phone (first valid). Corporate Phone is used only when the row has no email and no valid Mobile or Phone, because contacts are matched on phone first and a company number is shared by everyone there.
  - The other numbers, Title and Company Name stay on the lead as custom answers under their column header. Notes become one internal note.
- **Any file (2026-12-23).** The browser sends the file as raw bytes (BFF `POST /api/projects/[projectId]/csv-imports`, `application/octet-stream`, 5 MiB); the api decides the kind from the bytes (`csv/spreadsheet.ts`): a zip (.xlsx, .xlsm, .ods) or OLE container (.xls) is read with SheetJS 0.20.3 (first sheet, values only: no formulas, styles or macros; at most 25,000 sheet rows, and a sheet with data near that cut is refused as too long), and so is a ".xls" that is really an HTML table or SpreadsheetML 2003 XML (HTML cells stay text, so leading zeros survive); anything else is CSV text, UTF-8 or UTF-16 with a byte-order mark, separated by comma, semicolon or tab (the one with the highest count on any of the first 10 non-blank lines, so a title row does not decide it). Before SheetJS opens a zip, every entry is inflated with a running 64 MB output cap (`assertZipSafe`), so a zip bomb is refused even when its declared sizes lie. Whole numbers keep every digit (a phone saved as a number), dates become `YYYY-MM-DD`.
- **Messy tables** (`toTable` in `csv/parse.ts`): blank rows (also `,,,,` rows) are skipped and do not count towards the 10,000-row limit; the header is the first of the first 10 filled rows that names a known column (a one-cell row only by an exact alias), otherwise title rows are skipped down to the first row with at most one cell fewer than the widest; a blank header becomes `Column N`, a repeated one `Phone (2)` (cut so it stays within 200 characters); trailing empty columns are dropped.
- **Finding the columns** (`csv/detect.ts`, no one confirms them): exact header aliases first (English and Arabic, after lower-casing and turning `_ - . / :` into spaces), then safe word rules (e.g. `WhatsApp Number` → mobile, `Office Phone` → corporate phone, `Organization Name` → company). A header that only loosely says email or phone must also hold at least 50% emails or phone numbers. A column whose header says nothing becomes the email or the phone when 80% of its values are one and no column has that field yet; headers such as ID, code, price, order, date, created, submitted are never a phone, and date-shaped values (`2026-12-23`, `23/12/2026`) never count as phone numbers. The vague exact names `Number`, `رقم`, `Mail` and `Tel` also need at least 50% matching values. One column each for name, first name, last name and email; a second stays an extra field. Everything else is `custom`: kept on the lead under its own header.
- **Refusals with a reason** (422 `details.reason`, one sentence each on screen): `no_contact_column` (checked before anything is stored), `encrypted`, `unreadable`, `too_many_rows`, `too_many_columns`, `file_too_large`, `cell_too_long`, `unclosed_quote`, `empty`.
- Descriptors: website = `snippet` step, csv = `upload` + `mapping` steps (rendered by F14b wizard).

## Files touched
- A (Alex): src/modules/integrations/website/*, src/modules/integrations/csv/*, src/app/api/forms/[key]/*, public/forms.js, tests/fixtures/website/*, tests/fixtures/csv/*

## Dependencies
F4a, F1d.

## Edge cases
- Origin not allowlisted, honeypot filled, or rate limit hit → rejected silently (204).
- Row with neither phone nor email → skipped with reason.
- UTF-8 BOM, Arabic names, `;` delimiter, duplicate rows in the same file.
- File over 10k rows → refused before import.

## Out of scope
File storage (R2), scheduled imports, manual "Add lead".

## Test plan
- Snippet POST fixtures: valid, spam, wrong origin, burst.
- CSV fixtures: duplicates, Arabic, BOM, bad rows → correct summary counts.
