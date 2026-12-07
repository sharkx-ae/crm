# F13b · Technical plan (John, Release 3)

Owner: B (John) · Spec: [F13b](F13b-reports.md) · Extends: [F13a plan](F13a-technical-plan.md) · Tracker: F13.2 only (F13.3 stays cut) · PRD: [F13](../PRD.md#f13)
Written 2026-12-03 against the reports module as it stands after F13a. No mockup file is in the repo; the PRD says Reports add the campaign table and drop Won.

**Goal:** Managers and a client's own users open Reports and see lead quality for the last 7, 30 or 90 calendar days, in that client's time zone. Two tables, source and campaign, each row showing leads, MQL count, SQL count and SQL rate.

## Acceptance criteria

Copied from [F13b-reports.md](F13b-reports.md).

- [ ] Reports: 7/30/90 days; performance by source **and** campaign (leads, MQL, SQL, SQL rate per row).
- [ ] Definitions: MQL rate = (MQL+SQL)/leads; SQL rate = SQL/leads; first reply = first customer message → first outbound message.

AC2 is not a second chart. SQL rate on each row is `sql / leads`. The MQL **count** is status `mql` only, so a row's statuses still add up (new + mql + sql + not qualified = leads). MQL **rate** and first reply stay the Overview definitions (`overview.ts`); this response does not carry them, and it must not invent a by-manager reply time. The 30-day sums are checked against the Overview numbers, which already pin both formulas.

Build steps below assume the recommended answers in **Open decisions**.

## 0 · Starting point

| Piece | State |
|---|---|
| `windowCtes` in `api/src/modules/reports/overview.ts` | Private. Last **30** local calendar days, today included (`today - 29` inclusive, `today + 1` exclusive). `not l.is_test` for every role. Bounds compared to `created_at` so `leads_project_created_idx` can serve them. Selects `source`, not `campaign`. |
| `GET /reports/overview` | `report.read`, query `{ projectId }` only, no audit. Staff and client shapes via `projectOverview` (field-by-field copy). |
| `api/src/contracts/reports.ts` | `overviewResponse` only. No range, no campaign row. Web copy is generated. |
| Reports page | **Missing.** Nav item `reports` exists for staff and client (`nav/config.ts`) and is **hidden** (`READY` omits it; comment says F13b flips it). Route key is already `report.read` for all roles (`nav/routes.ts`). |
| `messages/en/reports.json` | Overview strings only. |
| `leads.campaign` | Nullable `text` (`leads/schema.ts`). No migration. |
| Seed | Frozen `now` `2026-11-25T10:00:00.000Z`, every demo client `Asia/Dubai`. Every real lead falls inside the 30-day window, so **90 days equals 30 days** on the seed. No null campaign. Two test leads (Lumière meta / Lip Filler Lookalike; Falcon meta / JVC 1BR Launch) must not appear. |
| Reuse on the web | `Table` / `Th` / `Td` (red header, `num` for the metric columns). `Tabs` (`underline`) for 7/30/90, URL-driven, same idea as Tasks `searchParams`. `format.percent` (one decimal) and `format.number`. `EmptyState`, `loading.tsx` skeleton, shell `error.tsx`. **Do not reuse** `RankedBars` (counts only, folds past 5) or the KPI strip (Overview already shows the five tiles; this spec does not ask for them). |

## 1 · Shared and risky

| Item | What | Who |
|---|---|---|
| Contract | Additive only, in `api/src/contracts/reports.ts`. `overviewResponse` stays. Own commit `contracts: reports breakdown query and response`, then `node scripts/sync-contracts.mjs`. One line on the CONTRACTS.md changelog. | Tell Alex before the push. No edit in his modules. |
| Overview SQL | `windowCtes` gains a `spanDays` argument (default 30) and selects `campaign`. `getOverview` keeps calling it with 30. Existing `overview.test.ts` must stay green. | John's module. No Alex note beyond the contract. |
| Migration | None. No new table, so no `client_access` row. | — |
| Worker / `lib` | None. | — |
| Audit | None. GET, same rule as Overview (`defineRoute` requires audit only for writes). | — |

## 2 · Build steps

Each step is at most an hour. Verify before the next. Tracker: `node scripts/track.js F13.2 --status now --pct 10 --note "Reports api started"` at step 2; `--pct 100 --status done --note "Reports by source and campaign"` after step 5. Do not touch F13.3.

| Step | What | Files | Tests | AC |
|---|---|---|---|---|
| 1 · 0.5h | Contract. Query `{ projectId, range?: 7\|30\|90 }` default 30. Response below. Sync the web copy. | `api/src/contracts/reports.ts`, generated `web/src/contracts/reports.ts`, `docs/specs/CONTRACTS.md` (one changelog line) | `api/src/contracts/web-shapes.test.ts`: parses a fixture; rejects `range: 14` and a rate outside 0–1 | Shape for AC1 |
| 2 · 1h | Query and route. Parameterize the window. `getBreakdown`. Register `GET /reports/breakdown`. | `api/src/modules/reports/window.ts` (the CTE, moved out of `overview.ts`), `overview.ts` (call it with 30), `breakdown.ts`, `projection.ts` (`projectBreakdown`), `routes.ts`, `index.ts` | `breakdown.test.ts`: all five clients, ranges 7 and 30, both tables equal a count taken from `buildSeed` in the test (not from the SQL). 30-day source **lead** totals equal `expected.json` `overview.bySource`. Sum of leads = window size; `(sum mql + sum sql) / sum leads` equals Overview `mqlRate`; `sum sql / sum leads` equals Overview `sqlRate` | AC1, AC2 |
| 3 · 1h | Edges and permission. | same test file; `api/tests/http/client-isolation.test.ts` (one case) | Zone boundary, 90-day cutoff (hand-built; the seed cannot show it), null/blank campaign, case-distinct names, `is_test` for staff and client, foreign client → 404, empty project → empty arrays, omitted range → 30, `range=14` → 400, audit count unchanged, JSON has no forbidden keys | AC1 edges |
| 4 · 1h | Page. Flip `reports` into `READY` in the same change as the page. | `web/src/app/.../reports/page.tsx`, `loading.tsx`, `web/src/components/reports/reports-screen.tsx`, `range-tabs.tsx`, `web/src/lib/data/reports.ts`, `web/messages/en/reports.json`, `web/src/lib/nav/config.ts` | Existing `structure.test.ts` starts requiring the page once it is ready. A small render test only if the table markup is awkward to see in e2e; otherwise step 5 covers it | AC1 on screen |
| 5 · 0.75h | Stubbed e2e. | `web/tests/e2e/support/fake-api.ts`, `fixtures.ts`, `web/tests/e2e/stubbed/reports.spec.ts` | Staff sees both tables and the three ranges; switching range changes a figure; empty client shows the empty state; client of Lumière on Pearl's URL is not-found; no CSV, funnel, Won, cost or manager column | AC1 path |

Order: 1 → 2 → 3 → 4 → 5. Step 4 can start once step 1 has landed. **About 4.25h.**

## 3 · Design

### Data model

No new column and no new table. Read `leads` (`source`, `status`, `campaign`, `created_at`, `is_test`, `project_id`) and `projects.timezone` through `withTenant`. Clients can already SELECT `leads`.

### API

`GET /reports/breakdown`

| | |
|---|---|
| Query | `projectId` (uuid), `range` optional, one of `7`, `30`, `90`, default `30`. Anything else is `VALIDATION` (400). |
| can() | `report.read` on that project. A client asking for another client gets **404** (`assertCan`), same as Overview. |
| Audit | none |
| Cache | none |

Window, same rule as Overview, span `N` ∈ {7, 30, 90}: `today` is `now` in `projects.timezone`; start is local midnight of `today - (N - 1)`; end is local midnight of `today + 1` (exclusive). Today is inside every range. Last 7 days is seven local dates, not a rolling 168 hours.

One transaction:

1. Read `b`. No row → `NOT_FOUND` (an empty aggregate must not look like a missing project).
2. `group by source` over the window: `leads`, `mql` (`status = 'mql'`), `sql` (`status = 'sql'`). Order: count desc, source text asc.
3. `group by nullif(btrim(campaign), '')` with the same counts. Order: count desc, name asc, blank last.

`sqlRate` is computed in TypeScript (`leads > 0 ? sql / leads : null`). A grouped row always has `leads ≥ 1`, so the rate on a row is a number. `not_qualified` and `new` stay in `leads` and in neither count. `is_test` is excluded in the CTE for every role. Do not use `hideTestLeads`.

Response (one shape for staff and client; `projectBreakdown` copies each field):

```ts
{
  range: 7 | 30 | 90,
  from: 'YYYY-MM-DD', // local start, inclusive
  to: 'YYYY-MM-DD',   // local today, inclusive
  bySource: { source, leads, mql, sql, sqlRate }[],
  byCampaign: { campaign: string | null, leads, mql, sql, sqlRate }[],
}
```

`campaign: null` is the "(no campaign)" bucket. The English words live in `reports.json`, not in the API.

Never return: `ownerId`, `ownerName`, `stageId`, `stage`, `notes`, `events`, `timeline`, `tasks`, `isTest`, `owners`, `whatsappState`, `medianFirstReplyMin`, `waiting`, `perDay`, `attribution`, `formId`, `externalId`, a manager id, a cost, a Won count, or a funnel. The allowlist above is the whole body.

### Web

`/p/[projectId]/reports?range=30` (omit `range` → 30). Server Component: `guardRoute('reports', projectId)` (`report.read`), then `getBreakdown(projectId, range)`. Invalid query values are coerced to 30 before the call, so a bad link does not hit the error page.

- **Ready:** two tables. Source names from the existing source catalog. Campaign text through `UserText` / `Bidi`. Counts with `format.number`, SQL rate with `format.percent` ("66.7%", and "0.0%" when the count is 0). `null` campaign → `reports.noCampaign` = "(no campaign)".
- **Empty:** both arrays empty → `EmptyState` "No leads in the last {n} days."
- **Loading:** `loading.tsx` skeleton of the range control and two tables.
- **Error:** the shell `error.tsx` (same as Overview). A foreign `projectId` is already not-found in the layout / `guardRoute`.
- No page title (PRD hides it). No primary red button. No 30s refresh (the URL holds the range; Overview's timer stays there). No KPI strip, no bars, no funnel.

`reports` joins `READY` so the item shows for staff and for the client.

## 4 · Test plan

Frozen `now` = `2026-11-25T10:00:00.000Z`. The test builds the expectation itself from `buildSeed(now)`: local calendar day in the client zone, drop `isTest`, keep days `today-(N-1)` through `today`, then group. That count is independent of the SQL. Do not add these rows to `expected.json` (that file stays the Overview oracle).

Windows that day, Asia/Dubai: 7 days `2026-11-19`–`2026-11-25`; 30 days `2026-10-27`–`2026-11-25`; 90 days `2026-08-28`–`2026-11-25`.

Real leads in range (90 = 30 for every client):

| Client | 7 | 30 and 90 |
|---|---|---|
| Lumière | 6 | 15 |
| Pearl | 5 | 13 |
| Nova | 6 | 12 |
| Falcon | 4 | 11 |
| Oasis | 4 | 11 |

Lumière, worked by hand (MQL = status `mql` only). Sort is count desc, then name.

**7 days.** Sources: tiktok 3 (mql 0, sql 0), google 1 (0, 1), meta 1 (1, 0), website 1 (0, 0). Campaigns: Skin Booster Search 3 (0, 0), Lip Filler Lookalike 2 (1, 1), Organic: website 1 (0, 0).

**30 days (and 90).** Sources: meta 6 (4, 2), tiktok 3 (0, 0), google 2 (0, 2), whatsapp 2 (0, 1), snapchat 1 (0, 1), website 1 (0, 0). Campaigns: Skin Booster Search 5 (1, 1), Hydrafacial Reels 3 (2, 1), Lip Filler Lookalike 3 (1, 2), Organic: WhatsApp direct 2 (0, 1), Botox Winter Offer 1 (0, 1), Organic: website 1 (0, 0). Source lead counts match `expected.json` (`meta` 6 … `website` 1). `(4+6)/15 = 0.6667` and `6/15 = 0.4` match Overview `mqlRate` / `sqlRate`.

Falcon's only "JVC 1BR Launch" lead is the test lead, so that name is absent. Staff and the client's own user get the same two arrays.

Hand-built (not the seed):

- **90-day cutoff.** Local midnight of `today - 89` is in; one second earlier is out. A lead older than 30 days and inside 90 changes the 90-day row and not the 30-day row.
- **Zone.** `2026-11-18T20:00:00Z` is 19 Nov 00:00 in Dubai (inside 7 days) and 18 Nov 21:00 in Casablanca (outside 7 days).
- **Campaign.** `null`, `''` and `'   '` are one row, `campaign: null`. `'Foo'` and `'foo'` are two rows. `'Foo'` and `' Foo '` are one row `'Foo'`.
- **Test lead** (today, its own campaign) changes no row for staff or for the client.
- **Empty project:** `{ bySource: [], byCampaign: [] }`, not 404.
- **Client of A on B:** 404. Body of a client 200 contains none of the forbidden keys.
- **Reads** leave `audit_log` and `change_feed` unchanged.
- **DST** (keep unless cut): a `Europe/Paris` project whose 7-day window crosses 25 Oct 2026 still buckets by local date.

Stubbed e2e (`web/tests/e2e/stubbed/reports.spec.ts`, fake `GET /reports/breakdown`, bodies parsed with the contract before they are sent):

- Staff, Lumière: both tables, fixture rows, ranges 7 / 30 / 90; choosing 7 changes a visible count.
- Empty client: the empty state, no table body rows.
- Client user: own client renders; `/p/<other>/reports` is the in-shell not-found. No owner, stage, export, funnel, or cost column.

## 5 · Edges, risks, cuts

| Risk | What the build does |
|---|---|
| Range boundaries in the client's zone, not UTC | The Overview bound (`today - (N-1)` local midnight, exclusive end the next local midnight). Today is included. Web formats `from` / `to` with `plainDay` (`timeZone: 'UTC'` on the `YYYY-MM-DD` string) so the browser zone cannot move them. |
| Campaign null, empty, or different only by case | Trim; null and blank share `campaign: null`. Case stays distinct (decision D2). |
| Client role must not see other clients or agent-level data | `guardRoute` + `assertCan` → 404. One response shape, no owner, stage, notes, events, tasks, manager, or first-reply-by-manager. RLS is the second wall. |
| Out of scope on purpose | Funnel, report CSV (F13.3), per-manager first reply, cost per SQL, Won, scheduled emails. No route, column, or string for them. |
| Seed cannot separate 30 from 90 | Hand-built lead past day 30. Do not treat "90 equals 30" on the seed as proof of the cutoff. |
| Empty `group by` looks like a missing project | The `b` row is checked first; only a missing project is 404. |
| Parameterizing `windowCtes` shifts Overview | Default span stays 30. `overview.test.ts` runs in the same `verify`. |
| A laptop `pnpm db:seed` uses `new Date()` | Tests pass the frozen `now`. Don't check the plan's table against an unfrozen database. |

**Cut first if late:** the Paris DST case; `from`/`to` on the response (the tab label is enough); AR and 360 screenshots (logical CSS is still linted; F2c covers RTL). Do not cut the seed tables, the 90-day hand-built cutoff, the blank-campaign row, the client 404, or the stubbed spec.

## 6 · Done

- Both acceptance criteria ticked in the spec.
- F13.2 at 100 / done. F13.3 still cut.
- `node scripts/verify.mjs --all` passes (typecheck, lint, tests, contracts sync) after steps 2–5.
- Step 5 also: `cd web && pnpm build && pnpm exec playwright test --project=stubbed tests/e2e/stubbed/reports.spec.ts`.
- Overview numbers are unchanged (`overview.test.ts`).
- No new dependency, no migration, no tenant read outside `withTenant`.

## Open decisions

| # | Question | Recommendation |
|---|---|---|
| D1 | Is the MQL column a count or the MQL rate? | **Count of status `mql` only.** SQL rate is the only rate on the row (PRD: "SQL rate per row"). MQL rate stays the Overview KPI and is cross-checked by the 30-day sum, not drawn here. |
| D2 | Campaign names that differ only by case. | **Two rows.** Trim whitespace. Do not case-fold: the agency should see "Foo" and "foo" as separate until they clean the ads. Blank, null and whitespace are one `(no campaign)` row. |
| D3 | Does Overview grow a 7/90 control too? | **No.** F13a left periods to this spec, and this spec is the Reports page. Overview stays "last 30 days". |
| D4 | Response `view` discriminator, like Overview? | **No.** Staff and client get the same fields. A discriminator with two identical branches adds nothing; the field copy is what stops a leak. |
| D5 | Default range and a bad `?range=`. | **Default 30.** The API returns 400 for anything other than 7, 30 or 90. The page coerces a bad query to 30 and only ever calls the API with a legal value. |
