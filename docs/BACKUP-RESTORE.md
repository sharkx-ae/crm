# Backup and restore

## Local drill

`scripts/backup-drill.mjs` uses the Docker Postgres on port 5433. It creates `sharkx_drill`, migrates it, inserts two clients with one lead each, dumps it, restores into `sharkx_drill_restored`, and checks the counts and one row-level security query. It refuses the names `sharkx`, `sharkx_test`, and `sharkx_e2e`.

```
node scripts/backup-drill.mjs
```

Docker Desktop must already be running. The script does not take a Railway backup and does not connect to anything but localhost.

### Result of the drill run on this machine

| | source `sharkx_drill` | restored `sharkx_drill_restored` |
|---|---|---|
| projects | 2 | 2 |
| leads | 2 | 2 |
| users | 2 | 2 |
| leads visible to client A (RLS) | 1 | 1 |

Client A is the user `drill-a@example.test`, a member of Drill Client A only. The query sets the `app_user` role and that user's id, then counts `leads`. One row is that client's lead. The other client's lead is not visible. The same count came back after the restore.

The two scratch databases are left in place so the counts can be checked again. Drop them with `DROP DATABASE` when you no longer need them. Do not drop `sharkx`.

## Staging and production

Railway's Postgres backups are the real backups. Turn them on for the production database before go-live, and confirm a backup exists before the first production migration. A restore of production is a Railway action in the dashboard: restore into a new database, point a scratch service at it, run the smoke checks from [STAGING.md](STAGING.md), and only then consider switching the api. Do not run `pg_dump` or `db:migrate` against Railway from a laptop.

To rehearse a restore without touching production, restore a Railway backup into a new database (or repeat the local script above) and run the five smoke flows in `web/tests/e2e/f15b-smoke.spec.ts` against that copy.
