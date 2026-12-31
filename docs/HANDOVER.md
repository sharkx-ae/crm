# Handover

SharkX CRM for the SHARKX agency. English only in this release. Three roles, and they do not nest: super admin, manager, client.

## What each role sees

| | Super admin | Manager | Client user |
|---|---|---|---|
| Clients home | every client, and Add client | every client, no Add client | no. Sign-in opens that user's own client |
| Team, audit log | yes | no | no |
| Overview, Leads, Reports | every client | every client | own client only |
| Inbox, Integrations | every client | every client | no. The client rail is WhatsApp and Connectors |
| Pipeline, Tasks, Contacts, Settings | every client | every client | not found |
| Lead fields | owner, stage, notes | owner, stage, notes | no owner, stage, notes, or internal events |
| Mark MQL / SQL / Not qualified | yes | yes | yes, on own leads |

A client user who opens another client's address, or a staff-only address, gets the not-found page. Hiding a menu item is not the protection: every action checks the role again.

## Ten jobs

1. **Sign in.** Open the site, enter email and password, then the six-digit code from the email. The code lasts 10 minutes. "Send a new code" replaces the previous one. Three sends in 10 minutes is the limit.
2. **Add a client** (super admin). Clients → Add client. Name, city, industry, and the first client's email. Create client. The new client opens on Overview, with the pipeline New, Contacted, Qualified, Visit booked, Won, Lost, and an invite email goes to that address.
3. **Invite a manager** (super admin). Team → Invite manager. They accept from the email, set a password, and then sign in with a code like everyone else.
4. **Invite another client user** (super admin or manager). Open the client → Settings → Client users → Invite. One client per person.
5. **Connect a source.** Open the client → Integrations. A card that says Awaiting access is waiting on platform approval. Website and CSV can be connected without Meta or Google. Test mode (below) uses recorded data for the connector and does not spend.
6. **Read a new lead.** Leads. A new lead is already assigned to a manager when round-robin is on (the default). Open the row for the source, the campaign, and the answers.
7. **Mark a lead.** On the row: MQL, SQL, or Not qualified. Not qualified asks for a reason from that client's list (Settings → Lead qualification). The mark is saved with the history and, when a mapping is on, a conversion row is queued. The hub card saying Test mode does not by itself stop that send. See Known limits.
8. **Reply path.** Inbox shows the WhatsApp thread. The CRM does not send WhatsApp messages. Staff notes on a chat are internal and are never shown to the client user.
9. **Follow up.** Tasks, on the client. A reminder email goes to the owner when a task is due. Business hours for that client are under Settings → Business hours.
10. **Turn a rule on.** Automation. A rule is a when (new lead from a source, no reply for N minutes, the client marks a status, unreviewed for N hours) and a then (assign, notify, create a task, move a stage). Each rule shows how many times it has run. Hours follow that client's business hours.

## Overview and Reports

Both use the last 30 days unless Reports is switched to 7 or 90.

- **Leads** is the count of leads in the window, excluding test leads.
- **MQL rate** = (MQL + SQL) / leads.
- **SQL rate** = SQL / leads.
- **Median first reply** is the median time from the customer's first message to the first outbound message. The CRM records that time. It does not send the reply.
- **New today** is leads created since midnight in the client's time zone.

Reports breaks the same counts down by source and by campaign: leads, MQL, SQL, and the SQL rate on each row. A client user sees their own client and no per-manager numbers. The agency home (super admin and managers) sums new leads, unreplied chats, overdue follow-ups, and connections to fix across clients.

## Automation

Round-robin is on for a new client: each new lead goes to the next active manager. Switching it off leaves new leads unassigned until someone assigns them. The response-time rule watches for no reply within N minutes (default 15) during business hours and notifies that lead's owner, in the bell and by email. Rules can be turned off without deleting them. The run count is the number of times the rule has fired.

## Test mode

The hub ribbon "Test mode" is the adapter's release flag. Meta and Google are still on recorded data for connecting and for pulling leads. That ribbon is not a switch the conversion sender reads. If a Meta dataset or a Google conversion action is saved for the client, a mark is posted. If neither is saved, the outbox row is marked skipped, and a skip is not retried. The CRM does not spend. Health checks still read the stored token expiry and the last data time. A live token probe runs about once an hour, and only when that connection's own mode is Live. Meta Lead Ads has no token probe. WhatsApp's probe is the same idea: the five-minute job only reads; the Graph probe is about once an hour.

## Known limits

- English only. Arabic and French are parked.
- Meta and Google conversion sending stays in Test mode until the platform approves the app and a dataset or conversion action is saved for that client. A skipped send is not retried later just because the dataset was added afterwards.
- The CRM does not send WhatsApp, does not manage ads, and does not take calls.
- Report CSV export is not in this release.
- There is one super admin.

## Training outline (30 minutes)

| Minutes | What you show |
|---|---|
| 0–5 | Sign in with a password and the emailed code. Point out the role in the top bar and Sign out. |
| 5–10 | Clients home. Open one client. Show that a manager sees every client and a client user sees only theirs. |
| 10–16 | Leads: search, the status tabs, mark SQL, and where Not qualified asks for a reason. The mark is saved. A conversion is posted only when a dataset or conversion action is saved; otherwise the row is skipped. |
| 16–20 | Overview numbers, using the MQL and SQL definitions above. Switch Reports to 7 days and read one source row. |
| 20–24 | Inbox: a thread, and the fact that notes are internal. Integrations: Connected, Needs attention, Broken, Not connected. |
| 24–28 | Automation: one rule, business hours, and a task with a reminder. |
| 28–30 | Who to call: a broken connection or a failed job goes to the operations runbook below. Questions go to the super admin. |

## Operations runbook

### A connection looks broken

Open the client's Integrations card. The note is a short code such as `token_expired`, `no_leads_14_days`, or `webhook_errors`, not a person's name or a token. Reconnect from that card (the platform's own login). One alert (bell and email) is sent per state change, and a connection that flaps is limited to three alerts an hour. `no_leads_14_days` is the exception: it shows "Needs attention" on the card and rings the bell, but emails nobody, because a quiet campaign is not a fault. When a real reason takes over from it (an expiry warning, `webhook_errors`), the alert is sent although the state stays "Needs attention". (WhatsApp's own email about the Business app not being opened for about 14 days is a real fault and is still sent.) A return to Connected updates the card and does not send an email. WhatsApp number health is on the same card; the hourly probe is separate from the five-minute read.

### A job failed

The worker logs a line with the job name and no personal data. The alert inbox receives one email per failure fingerprint per hour. Open the worker logs, read the job name (`webhook.process`, `conversion.send`, `email.send`, `integration.health`, and the others listed at boot). Fix the cause (a missing variable, a down database, a revoked token) and let the retry run. Do not paste message bodies or tokens into a ticket.

### Rotate a secret

Create the new value first, with a new key id (`k2:`, not another `k1:`). Set `TOKEN_ENC_KEY` to that new value and move the previous value into `TOKEN_ENC_KEYS_OLD` in the same change, on api and worker together. The api refuses to boot if the same key id is in both. Remove the old key only after a day of successful decrypts, and only when no stored token still uses it. For `INTERNAL_API_TOKEN`, set the same new value on api and web and redeploy both. For `META_APP_SECRET` or a platform client secret, set it on api and worker together. Never put a secret in git, in a log, or in an alert email.

### Restore a backup

Follow [BACKUP-RESTORE.md](BACKUP-RESTORE.md). Production restores happen in Railway, into a new database, and are checked with the smoke list in [STAGING.md](STAGING.md) before any switch. The local drill (`node scripts/backup-drill.mjs`) is the rehearsal: it proved two clients, two leads, and that client A sees only one of those leads after the restore.

### Incident response checklist

1. **Contain the account or integration (within 15 minutes):**
   - **Compromised user or client user:** Open Team (for a manager) or Client → Settings → Client users (for a client user) and click **Disable**. Disabling immediately revokes all active sessions, all trusted-device cookies, and all open invite/reset tokens.
   - **Revoke sessions without disabling:** Trigger a password reset for the user; completing the reset revokes every active session and every trusted device.
   - **Compromised platform token or webhook secret:** Open the client's Integrations card and click **Disconnect** (revokes where supported and deletes the stored token row), then rotate the app secret in the platform console and Railway.
   - **Compromised internal secret (`INTERNAL_API_TOKEN` or `TOKEN_ENC_KEY`):** Follow "Rotate a secret" above immediately across `api`, `worker`, and `web`.
2. **Preserve evidence (within 1 hour):** Export Railway logs for the affected window and query `audit_log` (Super Admin → Audit log) and `error_log` without copying PII, tokens, or message bodies into tickets.
3. **Notify:**
   - Inform Vansh and SHARKX leadership within 1 hour of confirming any unauthorized access or credential exposure.
   - If client lead or WhatsApp personal data was exposed, follow SHARKX's legal notification process and document the root cause and fix before re-enabling access.

### Monthly dependency and security routine

On the first Monday of each month:
1. Run `node scripts/security-scan.mjs` from the repository root (with Docker Desktop running so `gitleaks`, `trivy`, `semgrep`, and `actionlint` execute alongside `pnpm audit --prod`).
2. Review `docs/security/scan-summary.md` and `pnpm outdated` output in `api/` and `web/`.
3. Patch any Critical or High runtime vulnerability within 48 hours; bundle Medium/Low and minor dependency bumps into a monthly maintenance commit verified with `node scripts/verify.mjs --all`.


## Optimization and production-practice review (F15g)

A breadth-first review of the backend, frontend, and Railway operations is recorded in [optimization/optimization-report.md](optimization/optimization-report.md).

- **Checked:** Postgres indexes, pagination, connection pooling, `prune()` table bounds, route rate limits, Fastify body limits and timeouts, worker queue policies, Next.js bundle and client boundaries, polling, security/caching headers, Railway deploy configs, and dependency hygiene.
- **Fixed before go-live:** Bounded `pg.Pool` idle/connection timeouts (`api/src/db/index.ts`) and explicit Fastify default `bodyLimit` (256 KiB), `requestTimeout`, `connectionTimeout`, `keepAliveTimeout` (65 s, above Railway's 60 s proxy), and `maxParamLength` (`api/src/lib/http/plugin.ts`).
- **Planned (post-go-live backlog):** Add composite indexes on `leads (project_id, stage_id)`, `leads (project_id, owner_id)`, and `conversion_events (project_id, created_at)` after running `scripts/scale-seed.mjs` on local Docker Postgres; move `leads` and `contacts` list routes from `OFFSET` to cursor pagination; remove client-side Zod import from `bell.tsx`; run staging Lighthouse and Netherlands-to-US RTT measurements.

