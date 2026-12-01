# F3c T10–T15 review (working tree)

Fix pass after NOT READY. No commits. Date: 2026-11-30. Verdict: **READY for commit split** (dev proofs green; real WhatsApp still unchecked).

## Commands (re-proved)

| Command | Result |
|---|---|
| `cd api && docker compose up -d` | Postgres running |
| `node scripts/sync-contracts.mjs` | Synced; content diff only `audit.ts` + `leads.ts` |
| `node scripts/verify.mjs --all` | Pass — Safe to push (api + web) |
| api Vitest | **1520** passed / 0 failed |
| web Vitest | **925** passed / 0 failed / 3 skipped (total 928) |
| Biome on changed paths | Clean after fixes |
| `cd web && pnpm build` | Pass; `/p/[projectId]/inbox` present |
| `pnpm exec playwright test tests/e2e/stubbed/inbox.spec.ts` | **3 passed, 1 skipped** (AR off) |
| Full stubbed suite | Inbox green; unrelated `tasks.spec` flake seen once under parallel load |

## Findings → fix status

1. **Snapshot sync** — FIXED. `store` `listLoading` + `snapshot`/`forView`; workspace applies RSC after `router.replace` (thread still under search); loading skeleton. Proof: `store.test.ts`, `inbox-list.test.tsx`, inbox e2e Unread tab.
2. **Invalid message UUIDs** — FIXED. Deterministic `a1000000-…-4000-8000-…` ids; fake-api parses fixtures at module load; `tests/fixtures/inbox/fixtures.test.ts` + e2e thread parse.
3. **Stubbed inbox e2e** — FIXED. Staff / client / mobile 360 pass; AR skipped while `localeEnabled('ar')` is off. Client asserts Qualification MQL/SQL and no owner/assign/notes.
4. **Notes proofs** — FIXED. `notes.test.ts`: no text in client detail/timeline/exports/audit/`auditPage.parse`/logs; sanitize C0; XSS kept as text + `lead-notes.test.tsx` escaped DOM; `rules.leadNote` 30/min + 429; trim/4000/4001; client 403/404; staff foreign 404; audit once per accepted POST.
5. **Search UX** — FIXED. `SEARCH_MIN_CHARS = 2` (plan UI ≥2; api message-text ≥3); `tooShort` / `broad` wired + SR `role="status"`; `inbox-list.test.tsx`. Hardcoded-strings clean.
6. **Nits** — FIXED. Per-conversation `markingIds`; scroll always `behavior: 'auto'` (reduced-motion); biome on touched paths; Open chat stays cut.

## Suspicions

- **Mark-read deep link (D4 kept):** marks when bottom sentinel + tab visible; not when hidden. Proof: `thread-pane.mark-read.test.tsx`.
- **Audit viewer `lead.note_added`:** F1e UI still todo; `GET /audit?action=lead.note_added` parses via `auditPage` with `meta: { noteId }` only (`notes.test.ts`).
- **Outside §14:** `shell.test.tsx` (Inbox/WhatsApp nav), `leads.json` + `lib/actions/leads.ts` (notes actions) — minimal, necessary for T14/nav READY.

## Acceptance (post-fix)

### F3.6 — MET (stubbed)

Tabs/chips/search/thread/load-earlier/MQL/banners/mobile stack/client isolation: unit + stubbed e2e.

### F3.7 — MET (stubbed)

Assign (F4b) + staff notes writer; inbox has neither; client 403; audit meta noteId only; not in client projections/export.

## Commit split (unchanged order)

1. `contracts:` leads + audit (+ sync web)
2. notes api
3. John: nav READY
4. John: i18n inbox module
5. John: e2e fake-api + fixtures
6. John: lead-drawer + lead-notes + leads.json + actions (+ shell.test)
7. inbox UI
8. inbox e2e
9. docs + tracker

## Not verified

- Real WhatsApp data (T16 / plan §13)
- Manual checklist §13
- Arabic rendering while AR locale is off
