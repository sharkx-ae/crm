# Connector work log (code side, before UAT and go-live)

Started 2026-12-10. Newest entry last. Holds no secret, token or account id.
Scope: connector code, tests and fixtures only. Real-account steps are tracked in the F16 specs and `PROMPT-RUNBOOK.md`.

## 2026-12-10 · Analysis (no repo change)

- Checked what dev is left for UAT and production go-live (F15d window, D24 to D30 = 13 to 19 Dec). F15e, F15f and F15g (security audit, coverage, optimization) are entry gates for F15d and are not started. R3 (YAN CRM rebrand) is spec only, with 13 open decisions.
- Checked what dev is left for connectors. All five cards are still `release: 'fixture'`. About 40 open ⚑ markers in code:

| Connector | Open ⚑ (code) | Code work left |
|---|---|---|
| TikTok | 15 | C-T check (done, see below), then R-T review |
| LinkedIn | 7 | R-L review not run |
| Snapchat | 6 | D1 full verify after a2093e5, D2 review-report close-out, deploy |
| Meta Conversions API | 5 | needs a `test_event_code` run |
| Google Data Manager | 6 (+1 in lead-form service) | needs a `validateOnly` run |
| WhatsApp | none | blocked by Meta error 3441107 until Tech Provider approval |

- Wrote the prompts: UAT and go-live BUILD and REVIEW (F15d only), connector BUILD and REVIEW (one per connector).

## 2026-12-10 · TikTok code check (F9a, F16.5)

- Done by another agent: commit `fdc69e5` on `master`, not pushed. Verified by me: the commit exists, `process.ts` no longer reads `changes`, only `.claude-plugin/` is untracked.
- Result as reported: a refused lead read no longer saves the webhook body as a lead; the 15-minute export is the delivery path. Confirmed from docs: token does not expire, paths and `business_type`, error-code sets, create-time units. Still assumed: signature scheme and header, `is_test` on downloads, `lead/get/` response wrapper, zip over 10 MB, `x-lead-region`.
- Reported tests: TikTok 107 passed. Full api run 2204 passed, 1 failed (`tests/http/inbox.test.ts`, a 429 rate-limit test; passes alone). Looks timing-dependent and unrelated.
- Open: the commit message carries a `Co-authored-by: Cursor` line. Reword before push if not intended.
- Status: R-T review came back (below). Not safe to push yet.

## 2026-12-10 · TikTok review R-T of fdc69e5

- Forged webhook cannot become a lead: `changes` is not parsed, a refused `lead/get` is counted and skipped, bad or missing signatures store nothing. Retry-code sets, export parsing (BOM, quoted commas and newlines, empty and header-only files), token handling, sealed tokens and no-secret logging all checked. Fixtures still "docs, not recorded", `release` still `fixture`, tracker written by `scripts/track.js`.
- Findings, all small:
  1. should-fix `api.ts:420`: an unclosed quote in the CSV merges the rest of the file into one answer and drops later leads; an unquoted comma cuts a cell. Fix: throw `unavailable` if still inside quotes at the end; drop a row whose cell count differs from the header.
  2. should-fix `api.ts:551`: a zip result throws, so later forms on the connection are never downloaded and the 15-minute sweep retries forever. Fix: count a zip as a skip, do not throw.
  3. should-fix `webhook.ts:65`: docs say webhook answers are never stored, but a passing signature stores the full JSON including `changes` in `webhook_events`. Fix: reword to "never copied onto a lead" in F16e and Part H, or strip `changes` before `storeWebhook`.
  4. nit `process.test.ts:305`: test would not fail if the old save-on-refusal path returned; point it at a rejected code (`:279` is the one that does).
  5. nit `api.test.ts:99`: title still says ⚑1, which is confirmed.
- `node scripts/verify.mjs` stopped twice: master is 2 commits behind `origin/master` (19887bd, 70669ae), so typecheck, lint and tests never ran, and the inbox test question is open. Postgres on :5433 was not running (Docker Desktop not found).
- Verdict: safe to push and deploy **no**; safe to start the real TikTok account steps **yes**.
- Next: fix 1 to 5 in one commit, `git pull --rebase`, start Docker Postgres (`cd api && docker compose up -d`), run verify twice, then push on Vansh's word.


## 2026-12-11 · LinkedIn review R-L

- Reviewed F9.3 / F16.6 from the code, the fixtures and F16f. No live LinkedIn call. `release` stays `fixture`. John owns the module and must be told before this is pushed. The shared poll gained an optional stop for HTTP 426; Snapchat does not set it.
- No blockers. Five should-fixes, all fixed: a short leads page moved the cursor; a 10-digit `submittedAt` was read as milliseconds; answers were read only under `answerDetails`; one bad element failed the whole page; 426 left the card looking connected.
- Still assumed, and needs a real lead: the `submittedAtTimeRange` syntax when the page is empty, whether `start`/`count` are honoured, multiple-choice option text, and a 401 that means a missing lead permission rather than a revoked token. No body split was guessed.
- `git pull --rebase` refused because of unstaged TikTok and docs changes. HEAD was already even with `origin/master` (0 behind, 0 ahead).
- Postgres was already up (`sharkx-crm-postgres-1`). `node scripts/verify.mjs` exit 0. api: 134 files, 2231 passed, 12 skipped (2243). web: 75 files, 1105 passed, 5 skipped (1110). Api lint reported 17 warnings and 2 infos in other files; it did not fail.

## 2026-12-12 · LinkedIn Lead Sync access granted (LI2)

- Seen on the LinkedIn app SHARKX CRM: Lead Sync API (Standard Tier) is under Added products. The Auth tab lists `r_marketing_leadgen_automation`, `r_ads`, `r_ads_leadgen_automation`, `r_organization_admin`, `r_events`, `r_liteprofile`. No `rw_ads`. The CRM requests only the first two.
- Not yet done: read the decision email and note its date; set `LINKEDIN_CLIENT_ID/SECRET` on the production api and worker; release `master` to `main` (the R-L and LI3 fixes are not on production); then LI4 (client roles), LI5 (test lead, fixtures), LI6 (real lead, `release: 'live'`).
- R-L review is done (2026-12-11 entry above, commit d16452c). Tell John before it is pushed or released.
- Later 2026-12-12: Vansh set `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` on the production api and worker in Railway. `origin/main` already contains the LinkedIn code and the R-L fixes (`master` is 0 ahead), so the release step is done. Not yet checked: both services redeployed from d16452c or later; the LinkedIn card no longer says "Awaiting access"; the consent screen asks only for the lead and ad-account scopes. Then LI4 and LI5.

## Next

1. Read the R-T review; fix blockers; run `node scripts/verify.mjs` twice (watch the inbox test); push only when Vansh says so.
2. Snapchat D1 and D2, then deploy by the `master` to `main` release pull request.
3. LinkedIn R-L is done in this commit (not pushed). Tell John before pushing. A real lead still has to confirm the ⚑ items above.
4. Meta CAPI and Google Data Manager ⚑ check (docs part only; the real runs need a dataset and a Google account).
5. Real-account steps: TikTok app and approval, LinkedIn Lead Sync approval, Snapchat test form, then re-record fixtures and flip `release` to `live` in its own commit after one real lead.
