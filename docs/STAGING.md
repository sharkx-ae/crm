# Staging

Railway environment `staging`. This file is the checklist. Nothing here was deployed from a laptop: GitHub Actions billing is paused, and this session did not run `railway` commands, set Railway variables, or migrate anything except localhost.

Production is a different Railway environment. It deploys only from `main`, and `main` changes only through a `master` → `main` pull request after staging has been checked. Do not point staging and production at the same database, `INTERNAL_API_TOKEN`, `TOKEN_ENC_KEY`, or API key.

## Services

| Service | What it runs | Health |
|---|---|---|
| Postgres | Railway Postgres, Europe West, its own database | Railway's database status |
| api | `api/`, Fastify, port 8080. Railway runs `pnpm db:migrate` before the process starts | `GET /health` on the api |
| worker | `api/` worker entry. No port. Same database and `TOKEN_ENC_KEY` as the api | log line `queues registered` |
| web | `web/`, Next.js, port 8080. Calls the api over the private network | `GET /api/health` |

`APP_ENV=staging` and `NODE_ENV=production` on every service. `LOG_LEVEL=info`.

## Variables

The full table, including which service needs each name, is in [ENVIRONMENTS.md](ENVIRONMENTS.md) under "Release 2: every variable, per service". Staging uses different secret values from production. Set these before the first boot:

| Variable | api | worker | web |
|---|---|---|---|
| `APP_ENV=staging`, `NODE_ENV=production`, `LOG_LEVEL=info` | yes | yes | yes |
| `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` | yes | yes | |
| `PORT=8080` | yes | | yes |
| `APP_URL` = the public web URL, `https://`, no trailing slash | yes | yes | yes |
| `API_URL` = `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:8080` | | | yes |
| `INTERNAL_API_TOKEN` (32+ characters, the same value on both) | yes | | yes |
| `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL` | yes | yes | |
| `TOKEN_ENC_KEY` = `k1:` plus 32 bytes of base64, the same on api and worker, different from production | yes | yes | |
| `SEED_PASSWORD` | staging only, for a one-off seed | | |

Leave `META_*`, `GOOGLE_*`, `TIKTOK_*`, `LINKEDIN_*` and `SNAPCHAT_*` unset until that platform is approved. Unset, the webhook answers 404 and the card says "Awaiting access". `META_CAPI_TEST_EVENT_CODE` belongs on staging only, and only after the Meta test dataset exists. Never set it on production.

Generate a key with:

```
node -e "console.log('k1:'+require('node:crypto').randomBytes(32).toString('base64'))"
```

## Deploy order

1. Create the Postgres service and copy its `DATABASE_URL` into api and worker.
2. Set every required variable above. Confirm `TOKEN_ENC_KEY` starts with `k1:` and is not a bare base64 string.
3. Deploy the api. Railway runs `pnpm db:migrate` as that service's pre-deploy command (`api/railway.json`), then starts the api. The migrate command logs `migrations applied`. The api process does not migrate on boot. Do not run `pnpm db:migrate` from a laptop against this database.
4. Deploy the worker. Confirm `queues registered`, including `integration.health`.
5. Deploy the web. Open `/api/health` and expect `status: ok` with `checks.api` and `checks.db` both `ok`.
6. Smoke, in this order: sign in with the password and the emailed code; open one client; open Leads; open the integrations hub (cards may say "Awaiting access"); confirm the worker is still logging.

Seed, if you want the demo clients: a Railway one-off command in the api service, `pnpm db:seed`, with `SEED_PASSWORD` set on that service. Never from a laptop. Never against production.

## Rollback

Railway keeps the previous deployment. Roll back api, worker, and web to that deployment together. Most migrations only add tables, columns, and indexes. Migration 0013 also inserts conversion-mapping rows (ENVIRONMENTS.md, 0005–0015 notes, including the `NOT NULL` check on 0005). Do not write a down migration by hand. If a migration has already been applied, rolling the code back is safe only when the new code does not depend on a dropped column. Take a Railway backup before the first staging migrate.

## CI

`.github/workflows/ci.yml` is manual (`workflow_dispatch`) until GitHub Actions billing is restored. Do not switch it to `push` while billing is paused. When you run it by hand, it does the same checks as `node scripts/verify.mjs`: typecheck, `pnpm lint`, and Vitest in api and web, plus the contracts copy check. `pnpm audit` stays non-blocking. Playwright stays a local gate (`pnpm build && pnpm test:e2e` in `web/`) so the paused workflow does not gain a browser job.

## What you do yourself

- Create the Railway project and the four services if they are not there yet.
- Set the variables in the table, with fresh secrets, on staging only.
- Deploy api, then worker, then web, in that order.
- Run the smoke list above.
- After staging is green, open the `master` → `main` pull request. Production is a separate variable set and a separate database.
- Turn Meta and Google on only after platform approval, using the checklists in ENVIRONMENTS.md. Until then they stay in Test mode.
