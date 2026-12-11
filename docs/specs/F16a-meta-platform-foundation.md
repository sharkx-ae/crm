# F16a · Meta platform foundation (app, verification, production wiring)
Owner: Both (Alex builds and wires, SHARKX owns the business account) · Days 16–20 · Release none · Status: **mostly done** · Tracker: F16.1 · Related: F3a, F5, [F3-F5 guide](F3-F5-meta-go-live-guide.md), [setup log](F3a-meta-setup-log.md)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
One Meta app (SHARKX CRM) is verified, configured and wired to production, so WhatsApp ([F16b](F16b-whatsapp-go-live.md)) and Lead Ads ([F16c](F16c-meta-lead-ads-conversions-go-live.md)) can each go live on top of it.

## Done
| Step | What | Evidence |
|---|---|---|
| A1 | Business verification for SHARKX L.L.C FZ | Verified 2026-12-05 for both use cases |
| B1–B4, B6, B8 | App created, category, icon, domain, privacy and terms URLs | Set up; redone on the final domain |
| B9 | Lead Ads use case and permission set (the "Manage everything on your Page" use case for `pages_manage_metadata`) | Configured |
| C1–C3 | Production domains `tech.sharkx.ae` (web) and `api.tech.sharkx.ae` (api); variables set on api and worker (names and lengths checked); production deploys from `main` | Verified 2026-12-05 |
| C4–C5 | One webhook callback `https://api.tech.sharkx.ae/webhooks/meta`: verify token and signature, Page object, `leadgen` subscribed | Meta GET answered 200; bad token 403; unsigned 401 |
| Public pages | Home, `/privacy`, `/terms` live on the app domain (needed by Meta and Google reviews) | Live 2026-12-06 |
| L5 | App switched from Development to Live | 2026-12-07 |

## Not done
| Step | What | Waiting on |
|---|---|---|
| A3 | Company domain added and Verified in Business Settings, Brand Safety (data status: check) | SHARKX |
| A4 | Privacy, terms and data-deletion pages: live on `tech.sharkx.ae` since 2026-12-06, so confirm they satisfy Meta and close the step (data status still reads waiting) | Alex |
| A5, A6 | SHARKX written replies: production addresses, testers, pilot client, pilot Page and lead-access person, permission to request the four Lead Ads permissions | SHARKX |
| C4 re-check | The log only proves the verify call. Confirm all five WhatsApp webhook fields are subscribed: messages, account_update, history, smb_app_state_sync, smb_message_echoes | Alex |
| B5 | **Tech Provider.** Step 1 (verification) done; step 2 is App Review, submitted 2026-12-08; not done until Meta approves. SHARKX also confirms the Terms are accepted for SharkX L.L.C-FZ | Meta, SHARKX |
| B7 | Embedded Signup configuration: re-check it, then set `META_ES_CONFIG_ID` and `META_APP_ID` on web together and redeploy | Alex |
| C6 | Database region decision (database in the US, app in the Netherlands; legal pages say so) | Vansh |
| Merge | `master` is far ahead of `main`; `main` is not merged back after the home-page branch. Release PR `master` to `main` per CLAUDE.md | Alex |
| Deploy check | Before every release: the api log shows migrations applied and the newest journal entry matches `drizzle.__drizzle_migrations` (a missed pre-deploy migration broke webhooks on 2026-12-07; pre-deploy is now `pnpm db:migrate`) | Alex |

## Acceptance criteria
- [x] Business verified; app Live; production domains, variables and webhook callback verified.
- [ ] Tech Provider status approved by Meta.
- [ ] Embedded Signup configuration set and both web variables deployed.
- [ ] Release PR `master` to `main` merged; production runs the current schema.
- [ ] Database region decision written down.

## Dependencies
F1d (production base). F16b and F16c build on this spec. Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Edge cases
- The app secret, verify token and page tokens are never written to docs, logs or chat.
- Going Live does not grant permissions; they still need App Review (see F16b, F16c).

## Out of scope
New Meta products, ads management permissions, Instagram messaging.
