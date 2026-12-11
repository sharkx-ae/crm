# F15f · Test coverage to 90% across api and web
Owner: Both (Alex: `api/`, worker, db tests; John: `web/` components, actions, BFF) · Days 21–22 · Release none (hardening) · Tracker: F15.10 · PRD: [F15](../PRD.md#f15)

## Goal
Both apps report at least 90% coverage, measured the same way on every run, with a threshold that fails the gate if it drops. Runs before the security audit ([F15e](F15e-security-audit-scans.md)) so the audit's fixes land on tested code.

## Where we start (checked 2026-12-09)
- `api/` and `web/` each run Vitest 5.1.1. **Neither has a coverage provider, a coverage script, or any threshold.** The current percentage is unknown.
- About 130 api test files for 247 source files, and 77 web test files for 285 source files. Web tests are mostly pure-function and api-shaped; components opt into jsdom (`src/test/render.tsx`).
- Playwright flows (F15b) are browser tests and are **not** counted toward the 90%; they stay a separate smoke gate.
- `api/vitest.config.ts` excludes `tests/security-poc/**` and `tests/e2e/**`. Those stay excluded from the run and from the numbers.

## Sub-features
| # | Sub-feature | Est. |
|---|---|---|
| S1 | Measure: add the provider, run a baseline per app, publish the gap list | 0.5 d |
| S2 | Close api gaps (services, routes, worker jobs, adapters, lib) | 1.5 d (a guess until S1 gives the baseline) |
| S3 | Close web gaps (Server Actions, BFF routes, `lib/`, components, hooks) | 1.5 d (same) |
| S4 | Lock it in: thresholds, scripts, verify integration, docs | 0.5 d |

**Estimate risk.** 90% from an unknown baseline in about 4 person-days across about 200 test files is a hope, not a plan. After S1, re-estimate S2 and S3 from the measured gap and tell Vansh. Order of work is fixed: the 95% security-critical paths first, then the rest. If 90% overall is not reached by the end of D22, the run stops, the measured numbers and the gap list go in the final report, and Vansh decides whether to extend or accept; the thresholds are then set at the measured values (ratchet rule) and never lowered.

## Rules
- **New dependency, ask first.** Coverage needs `@vitest/coverage-v8` (dev dependency, exact version matching Vitest 5.1.1) in each app. CLAUDE.md forbids new dependencies without asking, so Vansh approves this one line before S1 starts. No other package is added (no Stryker, no Istanbul).
- **The number is honest.** Coverage is measured on source files the apps ship. `include` lists `src/**`; no file is hidden to reach 90%. Every exclusion is in the config with a one-line reason and is reviewed in S4.
- **Tests must assert behaviour**, not just execute lines. A test with no assertion that exists only to touch a file is rejected in review. Prefer the real Postgres (api) and existing fixtures over mocks of our own code.
- **No production code changes to make it testable**, except small, behaviour-neutral seams (inject a clock or a fetch). Bugs found while testing are fixed in their own `F15f:` commit with the failing test first.
- Test the owner's modules; for the other dev's module, add tests only through its `index.ts` and tell the owner (CLAUDE.md).

## Targets
| Scope | Statements | Lines | Functions | Branches |
|---|---|---|---|---|
| `api/` overall | 90% | 90% | 90% | 85% |
| `web/` overall | 90% | 90% | 90% | 85% |
| Security-critical (95% floor on each) | | | | |
| `api/src/modules/auth/**`, `api/src/lib/tenant/**`, `api/src/lib/crypto/**`, `api/src/lib/rate-limit/**`, `api/src/contracts/session.ts` (`can()`), `api/src/routes/webhooks/**`, `api/src/modules/webhooks/**` (signature check, dispatch, sweep), the per-platform webhook parsers in `api/src/modules/integrations/*/webhook.ts` (Snapchat has one), `api/src/lib/http/**` | 95% | 95% | 95% | 90% |
| `web/src/lib/security.ts`, `web/src/lib/session.ts`, `web/src/lib/action.ts`, `web/src/proxy.ts`, `web/src/app/api/**` | 95% | 95% | 95% | 90% |

Branch coverage is held a little lower because defensive `default:` cases and unreachable type guards inflate the denominator. The PRD line now reads "90%+ statements, lines and functions; 85%+ branches (90% on the security-critical paths)", so the two agree. The report shows the real value. If branches land at 90% or more, raise the threshold to it.

No single file under 70%, except files listed in the exclusion table.

## S1 · Measure
- Add `@vitest/coverage-v8` per app (after approval). In each `vitest.config.ts` add `coverage: { provider: 'v8', include: ['src/**/*.{ts,tsx}'], exclude: [...], reporter: ['text-summary', 'html', 'json-summary', 'lcov'], reportsDirectory: 'coverage' }`. `coverage/` is already in `.gitignore` (line 17); confirm it covers both apps.
- Scripts: `pnpm test:coverage` in each app (`vitest run --coverage`). The api run needs the Docker Postgres up (`docker compose up -d`) and uses the same serial file execution as today (see memory: do not override `VITEST_MAX_WORKERS` for api).
- Baseline report `docs/testing/coverage-baseline.md`: per-app totals, per-module table, the 25 lowest files, and a list of files with 0% (never imported by a test).
- Allowed exclusions, each with a reason in the config comment (start from this list, justify any addition):
  - `web/src/contracts/**` (generated copy; the api owns and tests the source)
  - `**/*.test.*`, `src/test/**`, fixtures, `**/*.d.ts`, `next-env.d.ts`
  - `api/src/db/migrations/**` (SQL, covered by the migration and RLS structure tests)
  - `api/src/db/seed/**` demo data builders only if the seed has its own run in `expected.json` check
  - `api/src/server.ts` and the bootstrap lines of `api/src/worker/index.ts` that only start listeners (the app factory and the job registry are tested)
  - `web/src/app/**/layout.tsx` and `page.tsx` shells that only compose tested components (the page's data logic must be in a tested function)
  - Type-only files (`types.ts`, re-export `index.ts` barrels)
- Anything else that looks untestable is a design smell: list it in the baseline and decide in S2 or S3, do not exclude it.

## S2 · Close api gaps
Priority order (highest risk first), stop when the targets are met:
1. Security-critical modules above (95% floor).
2. Webhook receivers and `processEvent` paths for each adapter (Meta, WhatsApp, Google, TikTok, LinkedIn, Snapchat, website forms): bad signature, replay, malformed, oversized, unknown account, partial failure.
3. Services with `can()` and audit: for each mutation test allowed role, denied role, other project, and that the audit row exists.
4. Worker jobs: success, retry on transient error, give-up and alert, idempotent re-run, poisoned payload.
5. Conversion outbox (Meta CAPI, Google Data Manager): exactly-once, backoff, mapping defaults, failure states.
6. `lib/` helpers: env validation (every branch), redaction, errors, rate-limit windows, token seal and rotation (`TOKEN_ENC_KEYS_OLD`), time zones and business-hours maths (edge: DST, midnight, month end).
7. Routes: every `routeSpecs` entry has a happy path, a validation error (400) and an auth failure; the existing isolation sweeps stay.
8. Error branches that need a failing dependency (database down, Resend 5xx, platform 429): use a small test double at the HTTP boundary, never at our own service layer.

## S3 · Close web gaps
1. `lib/` (action wrapper, session, security helpers, csv, api client, formatters, i18n helpers): table-driven unit tests, including the R1 regression cases (formula guard, `Sec-Fetch-Site`, last `X-Forwarded-For` hop).
2. Server Actions: each one with a valid input, an invalid input, an api error mapped to the translated message, and the pending-2FA and no-session cases.
3. BFF route handlers (`app/api/**`): auth, method, origin check, response headers (`no-store`), error mapping.
4. Components with logic: forms and their validation states, tables (sorting, filters, empty, loading, error), kanban move and rollback, drawer sections, hub cards (Live, Test mode ribbon, Awaiting access), bell polling and backoff, wizard steps, charts' data shaping (the SVG itself is not asserted).
5. Role-conditional UI: the same component rendered as super admin, manager and client shows or hides exactly the fields in the client-safe projection.
6. RTL and locale: components that branch on direction or locale render the logical-property classes (no `ml-`/`pl-`/`left-`); message catalog keys exist for every string (existing catalog test stays).
7. Accessibility checks that run in jsdom (labels, roles, focus ring class), kept cheap.

## S4 · Lock it in
- Set `coverage.thresholds` in each `vitest.config.ts` to the targets above (global, plus per-glob for the security-critical paths). Vitest fails the run when any is below.
- `node scripts/verify.mjs` runs `pnpm test:coverage` instead of `pnpm test` only when `--coverage` is passed (it adds time; measure it in S1 and write the number in `docs/STAGING.md`). Before the F15e audit and before any push to `main`, the gate is `node scripts/verify.mjs --all --coverage`. Once CI is back, the CI job runs it on every push.
- Update CLAUDE.md "Commands" and "Done per push" with the one new command; update `docs/STAGING.md` (CI section) and `docs/HANDOVER.md` (how to read the report, how to add a test).
- Final report `docs/testing/coverage-report.md`: totals before and after, the exclusion table with reasons, the 10 weakest files left and why.
- Ratchet rule: thresholds only go up. A change that lowers a threshold needs Vansh's approval.

## Acceptance criteria
- [ ] Coverage provider added in both apps with Vansh's approval; `pnpm test:coverage` works in each.
- [ ] Baseline published, with the gap list.
- [ ] `api/` at 90% statements, lines and functions, and branches at the target above; `web/` the same.
- [ ] Security-critical paths at their 95% floor; no file under 70% outside the documented exclusions.
- [ ] Every exclusion has a written reason and none hides shipped logic.
- [ ] Thresholds enforced by the test run; `verify.mjs --all --coverage` passes.
- [ ] Final coverage report written; handover docs updated.

## Data model / API / job changes
None. Test-only, plus config and docs.

## Files touched
- `api/vitest.config.ts`, `web/vitest.config.ts`, both `package.json` files (dev dependency and script), `.gitignore`, `scripts/verify.mjs` (`--coverage` flag), `CLAUDE.md` (one command line, needs Vansh's OK), `docs/testing/`, `docs/STAGING.md`, `docs/HANDOVER.md`.
- New and edited `*.test.ts(x)` beside the code they test; fixtures in `tests/fixtures`.

## Dependencies
F15a (suites exist), F9b (every connector exists, including the Snapchat receiver), F15.5 seed. Runs before F15e and F15g (they depend on it, per ORDER). Parallel with F15b (separate files). **Blocker:** Vansh must approve the `@vitest/coverage-v8` dev dependency before S1; until then F15e, F15g and F15d are all held up, so ask now.

## Edge cases
- Tests are slow with coverage on: keep the api suite serial as today; use `--coverage.reporter=text-summary` locally and the full set only for the report.
- A flaky test shows up under coverage timing: fix or quarantine with a dated note; a flaky suite does not count as covered.
- Real platform behaviour is not testable yet (Google, Meta live, LinkedIn, TikTok, Snapchat): the fixtures count, and the live checks stay in UAT.
- A module is another dev's: tests go through its `index.ts`, and a needed seam is requested, not edited in.

## Out of scope
Mutation testing, load and performance tests (see [F15g](F15g-optimization-review.md)), browser coverage from Playwright, visual regression, a coverage service or badge hosted outside the repo.

## Test plan
- Introduce a deliberate untested branch in a security-critical file: the run must fail on the threshold, then revert.
- Run twice from a clean checkout: the numbers are identical within 0.1%.
- Confirm the report ignores `tests/security-poc/**` and includes no file outside `src/`.
