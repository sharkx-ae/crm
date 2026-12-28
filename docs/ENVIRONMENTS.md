# ENVIRONMENTS

## The three environments
| | local | staging | production |
|---|---|---|---|
| Runs on | your machine (`pnpm dev` in `api/` and `web/`, Docker Postgres on :5433) | Railway env `staging` | Railway env `production` |
| Deploys | — | from `master` on Railway, automatic. GitHub CI is manual until billing is restored, so "Wait for CI" stays off | from `main`, which only changes through a `master` → `main` release PR of a commit already verified on staging; deployed by hand |
| URLs | web :3000, api :4000 | Railway staging domains (custom later) | `app.<domain>`, `api.<domain>` |
| Database | `sharkx` (+ `sharkx_test` for Vitest) | own Railway Postgres | own Railway Postgres + backups |
| Secrets/keys | dummy or none (`.env.local`) | staging-only values | production-only values |
| Email sender | none required | Resend, test sender/domain | Resend, SHARKX verified domain |
| Log level | `debug` | `info` | `info` |
| Platform accounts | fixtures | Meta, Google, TikTok, LinkedIn and Snapchat left unset until approval. The hub stays in Test mode. `META_CAPI_TEST_EVENT_CODE` only after a staging test dataset exists | live client accounts |

- Staging and production never share a database, `INTERNAL_API_TOKEN`, `TOKEN_ENC_KEY` or any API key.
- `APP_ENV` (local | staging | production) drives behaviour. `NODE_ENV` stays `production` on Railway.

## Meta and WhatsApp variables (F3a)
| Variable | api | worker | web | Rule |
|---|---|---|---|---|
| `TOKEN_ENC_KEY` | ✓ | ✓ | | `<id>:<base64 of 32 bytes>`. Required on staging and production, and whenever the Meta group is set. Different on every environment. Generate: `node -e "console.log('k1:'+require('node:crypto').randomBytes(32).toString('base64'))"` |
| `TOKEN_ENC_KEYS_OLD` | ✓ | ✓ | | optional, comma list of retired keys (decrypt only) |
| `META_APP_ID` | ✓ | ✓ | ✓ | numeric; public |
| `META_APP_SECRET` | ✓ | ✓ | | secret: signs and checks webhooks and `appsecret_proof` |
| `META_WEBHOOK_VERIFY_TOKEN` | ✓ | | | 32+ random characters (`openssl rand -base64 32`), the value typed into the Meta dashboard |
| `META_GRAPH_VERSION` | ✓ | ✓ | ✓ | `vNN.0`, default `v27.0`; the same value everywhere |
| `META_ES_CONFIG_ID` | | | ✓ | Facebook Login for Business configuration id (Embedded Signup); public |
| `META_LEAD_CONFIG_ID` | ✓ | | | Lead Ads Login for Business configuration id; public |
| `META_ONBOARDING_LIMITED` | ✓ | | | `true` until Meta business verification and access verification are done, then remove it |
- On `api`, `META_APP_ID` + `META_APP_SECRET` + `META_WEBHOOK_VERIFY_TOKEN` are all-or-none; on `worker` the first two; on `web` `META_APP_ID` + `META_ES_CONFIG_ID`. All optional on every environment: with none set the webhook answers 404 and the connect card shows "Awaiting access".
- `META_LEAD_CONFIG_ID` is not part of that group (api only). Unset keeps the classic `scope` dialog. Set it on the production api only, after the Lead Ads configuration exists. Staging leaves it unset.
- The Meta callback URL points at the **production api** only (`https://<production-api>/webhooks/meta`; Meta allows one per app). Staging leaves the Meta variables unset.
- Meta app settings: turn "Require app secret" on.
- **Before the release that contains F3a (deploy-blocking):** `TOKEN_ENC_KEY` is required on `api` and `worker` on staging and production even when no Meta variable is set. Without it both services refuse to boot (`Invalid … environment`). Set a fresh `k1:<base64 of 32 bytes>` on each (different per environment) and check that no value in the old plain-base64 format (no `k1:` prefix) is already there: it is rejected too. Staging and production keep `META_*` unset until the Meta app is ready (webhook 404, connect shows "Awaiting access").

## Release 2: every variable, per service
One table for the `master` → `main` release that carries release 2 (F3a, F3b, F4, F5, F6, F7, F8, F10a, F13a, F14b, R1, R2). "Req" = the service refuses to boot or the feature is broken without it. "Opt" = unset is safe (the platform card says "Awaiting access"). Production and staging use **different** values for every secret.

| Variable | api | worker | web | Notes |
|---|---|---|---|---|
| `NODE_ENV` = `production`, `APP_ENV`, `LOG_LEVEL` | Req | Req | Req | `APP_ENV` must be `production` on the production services (`local` writes mail to disk) |
| `DATABASE_URL` | Req | Req | | `${{Postgres.DATABASE_URL}}` |
| `PORT` = `8080` | Req | | Req | worker has no port |
| `APP_URL` | Req | Req | Req | public web URL, `https://`, no trailing slash. Worker needs it since F8b (task reminder emails link to it; the reminder job fails and alerts without it) |
| `API_URL` | | | Req | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:8080` |
| `INTERNAL_API_TOKEN` | Req | | Req | 32+ chars, the same on api and web |
| `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL` | Req | Req | | required outside local; worker sends alerts, reminders and connection emails |
| `TICKET_EMAILS_ENABLED` | Opt | | | `true` sends support ticket emails (R19); unset = paused, bells only. Restart the api after a change |
| `TOKEN_ENC_KEY` | Req | Req | | `k1:<base64 32 bytes>`; the same on api and worker; different per environment |
| `TOKEN_ENC_KEYS_OLD` | Opt | Opt | | only after a rotation |
| `API_PUBLIC_URL` | Opt | | | public api URL (Google webhook link shown to clients, Meta callback). Set it when Meta or Google is turned on |
| `META_APP_ID` | Opt | Opt | Opt | api + worker: with `META_APP_SECRET`; web: with `META_ES_CONFIG_ID` |
| `META_APP_SECRET` | Opt | Opt | | secret |
| `META_WEBHOOK_VERIFY_TOKEN` | Opt | | | api only; all three `META_*` on the api are all-or-none |
| `META_GRAPH_VERSION` | Opt | Opt | Opt | `v27.0`, identical everywhere |
| `META_ES_CONFIG_ID` | | | Opt | WhatsApp Embedded Signup; stays unset until the configuration exists |
| `META_LEAD_CONFIG_ID` | Opt | | | Lead Ads Login for Business configuration id; public. Not part of the all-or-none group; unset keeps the classic scope dialog |
| `META_ONBOARDING_LIMITED` | Opt | | | `true` until Meta verification is done |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Opt | Opt | | both or neither. The worker needs them since F11b: it exchanges the client's stored refresh token for an access token to send conversions to Google (without them every Google conversion row is skipped as "no google account") |
| `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET` | Opt | Opt | | both or neither (F9a). The worker needs them to poll and re-read leads. Needs `TOKEN_ENC_KEY`. Unset: the TikTok card says "Awaiting access", Connect is off and `POST /webhooks/tiktok` answers 404. Redirect URI in the TikTok app: `<APP_URL>/api/oauth/tiktok/callback` |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | Opt | Opt | | both or neither (F9b). The worker needs them to poll. Needs `TOKEN_ENC_KEY`. Unset: the LinkedIn card says "Awaiting access" and Connect is off. Redirect URI in the LinkedIn app: `<APP_URL>/api/oauth/linkedin/callback`. LinkedIn gives no response time for the Lead Sync product: the card stays on "Awaiting access" until it is approved (note it in the dependency log) |
| `SNAPCHAT_CLIENT_ID`, `SNAPCHAT_CLIENT_SECRET` | Opt | Opt | | both or neither (F9b). The api uses them to create each form's lead webhook; the worker uses them to renew the 30-minute access token. Needs `TOKEN_ENC_KEY`. Unset: the Snapchat card says "Awaiting access", Connect is off and `POST /webhooks/snapchat` answers 404. Redirect URI in the Snapchat app: `<APP_URL>/api/oauth/snapchat/callback`; the person who signs in must be an Organization Admin of the client's ad account. Webhook URL Snap calls: `<API_PUBLIC_URL>/webhooks/snapchat` |
| `META_CAPI_TEST_EVENT_CODE` | Opt | Opt | | **staging only** (F11a): the "Test events" code from Meta Events Manager, 1 to 64 letters, digits, `_` or `-`. The sender ignores it unless `APP_ENV=staging`; never set it on production. It is a `META_*` name but, unlike the others, it belongs on staging |
| `MOBILE_PLATFORM_CONNECT` | Opt | | | only `true` lets people sign in to a platform from the phone app (M16 S2). Unset = off: the api refuses and the app shows "Connect on the web". **Switch on only after M20 S0 passed on real phones** |
| `MOBILE_IOS_TEAM_ID` | | | Opt | Apple Team ID, for `/.well-known/apple-app-site-association` (M20 S1). Unset or malformed: the file answers 404 |
| `MOBILE_ANDROID_CERT_SHA256` | | | Opt | SHA-256 fingerprints of the Android signing keys, separated by commas, for `/.well-known/assetlinks.json` (M20 S1). Unset or malformed: 404. Add a new key before its build goes out |
| `SEED_PASSWORD` | staging only | | | for `pnpm db:seed`; never in production |
| `RAILWAY_GIT_COMMIT_SHA` | auto | auto | auto | set by Railway |

Conversion feedback (F11a Meta, F11b Google) needs no other variable: the per-client Meta dataset id and token, the Google Ads customer ID and the Google conversion action IDs are entered per client (dataset and token through the staff route, the Ads customer ID in the Google card, the conversion action IDs in Settings → Conversion feedback), never in Railway. `LINKEDIN_*` and `SNAPCHAT_*` are read by the api and the worker; leave them unset until those apps are approved. Not read by any service yet (do not set): `LEADS_URL` (web schema only, unused).

**What this release changes in the running system**
- **Eleven database migrations (0005 to 0015)** run as the api service's pre-deploy command (`pnpm db:migrate` in `api/railway.json`). That command logs `migrations applied`. The api process does not migrate on boot. They cover WhatsApp routing keys and sync/health columns, trusted devices, website forms and CSV imports, the stage uniqueness rule, pending contact names, the inbox read marks (0011, F3c), `conversion_events.last_attempt_at` (0012, F11a), and the default conversion mapping rows (0013, F11b), `projects.round_robin` (0014, F12; default on, so every existing client keeps round-robin) and the staff-only `rule` notification kind (0015, F12). Back up the production database first (or confirm Railway's backup) and never run `db:migrate` from a laptop. They only add tables, columns and indexes, except 0005, which sets `NOT NULL` on `wa_numbers.phone_number_id`, `wa_numbers.waba_id` and `integration_tokens.account_ref`: it fails if production already holds rows with those empty (run `select count(*) from wa_numbers where phone_number_id is null or waba_id is null` and the same for `integration_tokens.account_ref` first). Check the migrate log, then web `/api/health`.
- **Migration 0013 inserts data:** every existing client gets four `conversion_mappings` rows (New, MQL, SQL on, Not qualified off; Meta event names from the mockup, Google empty). It adds rows only where none exist, so it is safe to run twice and never overwrites an edited row. From the first mark after the deploy, a client with no Meta dataset queues events that are **skipped as "no dataset", and a skipped row is final** (it is not re-sent when the dataset is added later). Set a client's dataset before its leads are marked, or accept that earlier marks are not sent. Switch a status off in Settings → Conversion feedback to queue nothing for it.
- **The worker now does real work:** `webhook.process` (WhatsApp, Meta Lead Ads, Google), `wa.history.sync`, `meta.sweep` (cron every 5 minutes; it also re-queues stuck Google, TikTok and Snapchat webhook rows), `lead.poll.sweep` (cron every 15 minutes) and `lead.poll` (TikTok leads, F9a; LinkedIn leads, F9b: LinkedIn has no webhook, so a worker that is down for a day is backfilled from the stored cursor, up to 14 days. Snapchat leads arrive on the webhook, not by poll), `task.reminder`, `conversion.send` (Meta and Google, retries from 10 s, 8 times) and `conversion.sweep` (cron every minute, re-queues a lost send), `integration.health` (cron every 5 minutes: each adapter's `health()`, and a platform probe about once an hour when that connection is in Live mode; Meta Lead Ads has no probe), plus `email.send` and `csv.import`. A worker that is down means no incoming WhatsApp messages or leads are processed and no reminders go out (webhook rows are stored, then picked up when it is back). Watch the `worker` service logs after the deploy for `queues registered`, including `integration.health`.
- **First boot with the Meta variables unset is fine:** webhook answers 404, WhatsApp, Meta, Google, TikTok, LinkedIn and Snapchat cards say "Awaiting access". Turning each platform on is the Meta and Google checklists in this file and `docs/specs/F3a-meta-setup-log.md`.
- **Single language:** the language switcher is off and URLs have no locale prefix (R2); email links are built the same way.

**Release gate:** deploy staging from `master` with the table above (Meta, Google, TikTok, LinkedIn and Snapchat unset). CI is manual and Railway "Wait for CI" stays off while GitHub Actions billing is paused. Then web `/api/health` is ok, one real sign-in with a code email works, and the worker log shows the queues registered, including `integration.health`. Then open the `master` → `main` PR.

## Demo data for one client (Railway database)

Railway's Postgres has no public address, so `pnpm db:seed` cannot be run from a laptop against it, and it must never be (it resets). For a demo on one real client, use the generated SQL: it only adds rows for the one client named inside, it never resets or changes users, and it queues nothing (no Meta or Google conversion event, nothing sent to WhatsApp).

1. `railway connect Postgres` (opens psql through Railway).
2. `\i api/sql/falcon-demo-apply.sql`. About 255 leads for Falcon Properties over the last 30 Dubai days (0 to 18 a day, six days near 15), about 580 WhatsApp messages, 5 follow-up tasks. It stops at the first error and rolls everything back.
3. Re-run it any time: it first deletes its own earlier rows (every lead id starts with `demo-falcon-`), then adds the new ones. Timestamps are relative to the moment it runs, so run it shortly before a demo.
4. `\i api/sql/falcon-demo-remove.sql` deletes exactly those rows (and the demo WhatsApp number it created, if the client had none).

Notes: leads are shared round robin among the active managers, so real staff names show as owners; people are made up (`@example.com` emails, `555` phone blocks), and a demo phone that a real contact already has is moved to another block. Regenerate the files with `node src/db/seed-falcon-demo.ts --sql > api/sql/falcon-demo-apply.sql` (and `--sql-remove`), writing them with a plain redirect: a byte-order mark makes psql fail on the first line.

## Where secrets live
- Railway variables, per environment and per service. This is the only source for staging/production.
- GitHub Actions: CI uses dummy, non-secret values in `ci.yml`. Repository secrets only if CI ever needs a real one.
- Never in git: `.env*` is ignored except the two `.env.example` files (`web`, `api`).
- Local: `web/.env.local` and `api/.env.local`, copied from the examples.

## Add a new variable
1. Add it with a comment to the right `.env.example` (`web` or `api`).
2. Add it to that app's `src/lib/env.ts` schema (required or optional, per environment if needed).
3. Set it in Railway for **staging and production** on every service that reads it (api and worker share most).
4. If tests need it, add a dummy value to `.github/workflows/ci.yml`. Mention it in the commit message.

## Rotate a secret
1. Generate a new value (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`).
2. Replace it in Railway for that environment only; Railway redeploys the affected services.
3. Confirm the healthchecks are green, then revoke the old key at the provider (Resend, Meta, Google…).
4. Note: `INTERNAL_API_TOKEN` must be changed on `api` and `web` together (until both have redeployed, web calls get 404); it does not sign anyone out. Rotating `TOKEN_ENC_KEY`: generate `k2`, set `TOKEN_ENC_KEY=k2:<base64>` and move the previous value into `TOKEN_ENC_KEYS_OLD` on `api` and `worker` together (ARCHITECTURE §8); do not delete the old key until no row uses it.

## Manual setup steps (you, in the UIs)
**GitHub**
1. Create a private repository (Conalytic or SHARKX organisation). Push `master` (the working branch) and `main` (the release branch, created from it).
2. Settings → Rules → Rulesets, two branch rulesets:
   - `master`: **only** block force pushes and deletions. Do **not** require pull requests or status checks: the team pushes straight to `master`, and those rules would block that. The gate before a push is `node scripts/verify.mjs`. GitHub CI is manual until billing is restored, so keep Railway "Wait for CI" off and turn it on again when CI is re-enabled in `.github/workflows/ci.yml`.
   - `main`: block force pushes and deletions and **require a pull request before merging**, so nothing is pushed to `main` directly. It only changes through a `master` → `main` release PR.
3. Actions: keep enabled for the repository; no secrets needed now.

**Railway** (SHARKX's Pro account, Conalytic invited as admin)
1. New project `sharkx-crm`. Environments: keep `production`, add `staging` as a new **empty** environment (don't duplicate, so no secrets are copied).
2. In **each** environment: add a PostgreSQL database (check it is version 18 to match local and CI).
3. In each environment add three services from the GitHub repo (install the Railway GitHub app when asked), all region **Europe West (Amsterdam)**. Each service's Settings → Root Directory, Config-as-code path and Watch Paths:
   - `web` → root `/web`, config `/web/railway.json`, watch `/web/**`
   - `api` → root `/api`, config `/api/railway.json`, watch `/api/**`
   - `worker` → root `/api`, config `/api/railway.worker.json`, watch `/api/**`
4. Deploy triggers: **staging**: branch `master`, automatic deploys on, "Wait for CI" **off while GitHub CI is paused** (turn it on again when CI is re-enabled in `.github/workflows/ci.yml`). **production**: branch `main`, automatic deploys **off**; after the `master` → `main` release PR is merged, deploy that commit by hand.
5. Variables (set separately in each environment):
   - Templates with every variable: `api/.env.production.example` and `web/.env.production.example` (never read by the app; the values live in Railway). Use real values: no `<placeholder>` text, no quotes. A wrong `APP_ENV` is dangerous (`local` writes emails to disk and uses non-secure cookies).
   - `api`: `NODE_ENV=production`, `APP_ENV`, `LOG_LEVEL=info`, `PORT=8080`, `APP_URL` (web URL with `https://`), `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `INTERNAL_API_TOKEN` (same value as web), `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL` (the three email variables are required outside local; without a real key no sign-in code or invite is sent), **`TOKEN_ENC_KEY`** (required, see the Meta section: without it api and worker do not boot). Optional, set when a platform is turned on: `API_PUBLIC_URL`, the `META_*` and `GOOGLE_*` groups ([release 2 matrix](#release-2-every-variable-per-service)). Staging only: `SEED_PASSWORD` for `pnpm db:seed` (demo users' password); never set it in production.
   - `worker`: `NODE_ENV=production`, `APP_ENV`, `LOG_LEVEL=info`, `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL`, `APP_URL` (same as the api; task reminder emails link to it), **`TOKEN_ENC_KEY`** (the same value as the api; required). Optional: the `META_*` (minus the verify token) and `GOOGLE_*` groups, same values as the api
   - `web`: `NODE_ENV=production`, `APP_ENV`, `APP_URL`, `PORT=8080`, `API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:8080`, `INTERNAL_API_TOKEN` (the same random value as the api, new per environment)
6. Networking: generate public domains for `web` and `api` (api is public only for webhooks/OAuth/forms). No public domain for `worker`. Custom domains when SHARKX gives DNS access.
7. First deploy: the api pre-deploy command logs `migrations applied`, then open web `/api/health` → `"status":"ok"`. The api process does not migrate on boot.
8. Turn on Postgres backups in the production Railway database by hand. The local rehearsal is `node scripts/backup-drill.mjs` (see `docs/BACKUP-RESTORE.md`). Do not run `pg_dump` or `db:migrate` against production from a laptop.
9. If Railway cannot build Node 26: set `RAILPACK_NODE_VERSION=24` on all three services and tell the team.

## Release checklist: F5 (Meta Lead Ads) and F6 (Google lead forms), phase 1
Plan: [F5-F6-technical-plan](specs/F5-F6-technical-plan.md). **The release is safe to deploy with none of this done**: every new variable is optional, there is **no migration**, and with the variables unset the Meta and Google cards say "Awaiting access" and Connect stays off. Do the steps below to turn each platform on. Staging keeps the Meta and Google variables unset (Meta allows one callback URL per app, and the F3a decision is that platform checks run in production).

**What the release changes in the running system**
- A `webhook.process` handler runs in the **worker** (Lead Ads, Google and, since F3b, WhatsApp deliveries).
- New routes: `api` `POST /webhooks/google` (public, key-checked), `POST /oauth/:platform/complete` (session) and `GET|PUT /projects/:id/integrations/:platform/{choices,forms}`, `GET .../google/webhook`; `web` `GET /api/oauth/:platform/callback`.
- The OAuth redirect URI is on the **web** app, not the api: `<APP_URL>/api/oauth/meta/callback` and `<APP_URL>/api/oauth/google/callback`. `APP_URL` on the api must be the public `https://` web URL.

**Railway (production, when you turn a platform on)**
| Service | Variable | Value |
|---|---|---|
| api | `API_PUBLIC_URL` | public `https://` URL of the api (the Google webhook link shown to clients is built from it) |
| api, worker | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from Google Cloud (below); both or neither |
| api, worker | `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION` (+ api: `META_WEBHOOK_VERIFY_TOKEN`) | as in F3a; unchanged |
| api | `META_LEAD_CONFIG_ID` | Lead Ads Login for Business configuration id; public. Optional. Production api only |
| api, worker | `TOKEN_ENC_KEY` | already required; the same value on both |
| web | nothing new | `APP_URL` must be the public web URL |
- Redeploy `api`, `worker` and `web` after setting them. Check: web `/api/health` ok; api logs show no `Invalid … environment`.
- Check that **no staging value is copied to production** (`TOKEN_ENC_KEY`, `INTERNAL_API_TOKEN`, Google and Meta secrets differ per environment).

**Meta (developers.facebook.com, the SharkX app)**
1. Use cases / products: add Facebook Login (and keep WhatsApp). Facebook Login → Settings → **Valid OAuth Redirect URIs**: `<APP_URL>/api/oauth/meta/callback`.
2. Webhooks → object **Page** → callback `<API_PUBLIC_URL>/webhooks/meta` (the same callback WhatsApp uses: one per app) with `META_WEBHOOK_VERIFY_TOKEN` → subscribe the field **`leadgen`**.
3. Permissions to request in **App Review** (screen recording per permission): `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` (add `business_management` only if the Review asks for it). Business verification must be complete.
4. Until approved the app is in dev mode: only people with a role on the app can connect, and the connector keeps its **Test mode** ribbon on the hub.
5. Test: Facebook's **Lead Ads Testing Tool** on a Page with a lead form. The lead must appear in the CRM in ≤30 s and be flagged as a test lead. Confirm the real marker text and Graph error codes marked ⚑ in the plan, then re-record `api/tests/fixtures/meta/`.
6. Go live: app mode **Live**, then change `release` to `'live'` for `meta` in `api/src/modules/integrations/hub/registry.ts`.

**Google (console.cloud.google.com)**
1. Create a project; enable the **Data Manager API**.
2. OAuth consent screen: add scopes `openid`, `email` and `https://www.googleapis.com/auth/datamanager`. **While the consent screen is in "Testing", refresh tokens expire after 7 days**: publish it (and complete Google's verification for the sensitive scope) before real clients connect, and list SharkX staff as test users until then.
3. Credentials → OAuth client ID (Web application) → **Authorized redirect URI**: `<APP_URL>/api/oauth/google/callback`. Put the client id and secret in Railway (above).
4. Per client, a Google Ads admin opens each lead form → webhook delivery → pastes the **URL and key** shown in the CRM wizard → "Send test data". A reconnect issues a new key: paste it again into every form.
5. Optional, decision pending: a Google Ads **developer token** from SHARKX would let the wizard list accounts and forms (today the customer ID is typed in and forms appear with their first lead).
6. Go live after one real lead per form type (Search, YouTube, Demand Gen): change `release` to `'live'` for `google` in the same registry file.

**Still open after this release** (see the plan, §12–§13)
- The `integration.health` job (F14a) calls each adapter's `health()` every five minutes, including Meta and Google. A platform probe, where the adapter has one, runs about once an hour and only in Live mode. Meta Lead Ads has no probe.
- Meta App Review, the Lead Ads Testing Tool check, a real Google form, and the Google developer-token decision.
