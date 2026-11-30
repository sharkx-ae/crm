# F5 · B9: which Facebook Login does the Lead Ads connect use? (technical plan)

Status: Path B code built (`META_LEAD_CONFIG_ID`). The Meta configuration is not created yet. §3.3 and §3.4 are not built. Owner: Alex (Meta Lead Ads, `lib/env.ts`). Date: 2026-11-30.
Context: [Meta go-live guide](F3-F5-meta-go-live-guide.md) step B9, [F5-F6 plan](F5-F6-technical-plan.md), [setup log](F3a-meta-setup-log.md) risk 1. Checklist page: `docs/meta-go-live.html`.

## 1 · The question

The Lead Ads connect sends the person to the **classic** Facebook Login dialog and asks for permissions with a `scope` list (`loginUrl`, `api/src/modules/integrations/meta/graph.ts:16`):

```
https://www.facebook.com/v27.0/dialog/oauth?client_id&redirect_uri&state&response_type=code
  &scope=pages_show_list,pages_manage_metadata,leads_retrieval,pages_read_engagement
```

Our Meta app has **Facebook Login for Business** (created for WhatsApp Embedded Signup). Login for Business is driven by a **configuration id** (`config_id`) that holds the permissions and token type, and, as far as we know, does not honour `scope`. If so, the dialog would return a token without the Page permissions and every later call (`me/accounts`, `leadgen_forms`, `subscribed_apps`, lead retrieval) fails. A review video recorded on the wrong flow would be wasted, so this is settled before E1b.

What stays the same either way: the callback (`/api/oauth/meta/callback` on web → `POST /oauth/meta/complete` on the api), signed state bound to the user, code → long-lived user token → `me/accounts` → sealed Page tokens, `debug_token` expiry. Only the **dialog URL**, and possibly the **token exchange**, can change.

## 2 · Step 0: the check (no code, about 30 minutes, you do it in the Meta dashboard)

Do these on `developers.facebook.com`, app "SHARKX CRM", in this order. Write each result in `F3a-meta-setup-log.md` risk 1.

1. **Can classic Facebook Login be added?** Use cases (or Add product): look for "Authenticate and request data from users with Facebook Login" / the Facebook Login product (not "for Business"). Added, or only offered as Business? Note what you see.
2. **Can the Lead Ads permissions be added to the app in dev mode?** `pages_show_list`, `pages_manage_metadata`, `leads_retrieval`, `pages_read_engagement` under the Lead Ads use case (B8). They are "Ready for testing" for app-role users; do not request App Review yet.
3. **Try the dialog.** As an app-role user (Tester or Developer) who is admin of a test Page, open the §1 URL in a browser with your App ID, a redirect URI listed in Valid OAuth Redirect URIs (B6, or temporarily `https://localhost/` if the page allows it), and any `state`. Pass if the consent screen lists **Pages** and **leads** access and the redirect carries `?code=`.
4. **Prove the token.** Exchange the code (Graph API Explorer or `curl`, never pasting the secret into chat) and call `GET /me/permissions`. Pass if all four permissions are `granted`. Then `GET /me/accounts` returns the test Page with an `access_token`.
5. **Record:** which product is on the app, whether `scope` was honoured, the permission list returned.

Decision:

| Result | Path |
|---|---|
| Dialog works and §4 shows four granted permissions | **A**: no code change. Tick B9, update the setup log |
| Classic cannot be added, or the dialog ignores `scope` | **B**: second configuration id (§3) |
| Neither works with an app-role user | **C**: stop and ask (§5) |

## 3 · Path B: a second configuration id (code change)

A Login for Business **configuration** for Lead Ads, separate from the WhatsApp one (`META_ES_CONFIG_ID`, which has WhatsApp permissions and lives on web).

### 3.1 Meta side (before the code)

Facebook Login for Business, Configurations, Create (this is B7's screen, but a different configuration):
- Token type: **User access token** (the callback needs `me/accounts`). A system-user token would not.
- Permissions: the four above.
- Copy the **Configuration ID**. Public, like `META_ES_CONFIG_ID`.
- Valid OAuth Redirect URIs (B6) must contain `https://<web>/api/oauth/meta/callback` exactly.

### 3.2 Code, one commit per lane (`F5: ...`, Alex's modules, no contract change)

| File | Change |
|---|---|
| `api/src/lib/env.ts` | New optional `META_LEAD_CONFIG_ID` (`/^\d{1,32}$/`), api only. Not part of the all-or-none group: unset means "use `scope`" (Path A behaviour). `MetaEnv` gets `leadConfigId?: string` and `metaEnvOf` passes it |
| `api/src/modules/integrations/meta/graph.ts` | `loginUrl(c, redirectUri, state, configId?)`. With a `configId`: send `config_id` and `override_default_response_type=true` **instead of** `scope`; without: today's URL, unchanged |
| `api/src/modules/integrations/meta/service.ts` | `metaStart` passes `cfg.meta.leadConfigId` to `loginUrl` |
| `api/tests/http/lead-sources.test.ts` | Existing test keeps asserting `leads_retrieval` (no config). New test: with `leadConfigId` the URL has `config_id`, has no `scope`, still has `state` and `redirect_uri` |
| `api/src/lib/env.test.ts` | Accepts a numeric id, rejects a bad one, unset is fine |
| `docs/ENVIRONMENTS.md`, `docs/meta-go-live-data.js`, setup log | New variable row (api only), B9 status, risk 1 outcome |

The fallback keeps every environment that does not set the variable exactly as today, so the change is safe to ship before Meta is ready.

### 3.3 Possible second change: the token exchange

`exchangeLoginCode` (`graph.ts:30`) does code → short token → `fb_exchange_token` → long-lived. A Login for Business **user-token** configuration should still work with that. If the real response differs (the code exchange already returns a long-lived token, or `fb_exchange_token` is rejected), make the second call tolerant: on a rejected exchange keep the first token and read the expiry from `debug_token` (already done by `tokenExpiry`). Do this only if step 0 or the first real connect shows it. Record the real response as `api/tests/fixtures/meta/oauth-token.json` (fixtures stay fake-valued).

### 3.4 Hardening (optional, own commit, tell John first)

The callback never checks which permissions the person actually granted. A person who unticks one, or a dialog that ignores `scope`, connects "successfully" and fails later. `tokenExpiry` already calls `debug_token`; extend its schema with `scopes` and fail the connect with `reason: 'permissions_missing'` when `leads_retrieval` or `pages_show_list` is absent. `reason` is a free string in `contracts/hub.ts`, so no contract change; John adds `integrations.reason.permissions_missing` to `web/messages/en/integrations.json`. Worth doing: it turns a silent failure into a clear message and makes step 0 reproducible in the app itself.

## 4 · Acceptance

- [ ] Step 0 done and written in the setup log (product, `scope` honoured or not, permissions returned).
- [ ] Path A: B9 ticked, nothing else. **Or** Path B (code done, see §7): `META_LEAD_CONFIG_ID` set on the api (production only; staging leaves `META_*` unset), connect works end to end for an app-role user.
- [ ] After connect: `GET /me/permissions` shows the four permissions; `me/accounts` lists the Page; `debug_token` expiry is read; one Page token is stored sealed.
- [ ] Lead Ads Testing Tool lead arrives within 30 s (L2), so the webhook path (C5) is proven as well.
- [x] `node scripts/verify.mjs` passes; no new dependency, no secret or token in a log or a fixture. (25e61fc: contracts in sync, api typecheck, lint, 1597 tests. Re-checked 2026-11-30: `pnpm typecheck` clean on master.)
- [ ] Only then record the E1b review videos.

## 5 · Path C and risks

- **No dialog works for an app-role user.** Do not rebuild the flow. Alternatives, each needing a decision first: a Business-Manager **system user** token per client (client assigns the Page to SharkX's business; no user dialog, but a different onboarding and a different token type), or the Marketing API leadgen path. Both are Extras until agreed (CLAUDE.md "Never").
- **Dev-mode limits.** Only app-role users can connect until App Review passes; test with a Tester or Developer, not a client owner (D1).
- **One callback per app.** Real connects run on **production**, with a "SHARKX test" client (D2). Never a real client.
- **Facts from Meta's docs that are unconfirmed here** (check the day you do it, as F3a did): the exact `config_id` + `override_default_response_type` parameters for the code flow, whether `scope` is ignored with a configuration, and whether the current dashboard still offers classic Facebook Login on this app.
- **Unrelated, found while reading:** `loginUrl` and the WhatsApp Embedded Signup both use `META_APP_ID`; keep the two configuration ids named separately (`META_LEAD_CONFIG_ID` on api, `META_ES_CONFIG_ID` on web) so they are never swapped.

## 6 · Order of work

1. Step 0 in the dashboard (you), results into the setup log.
2. Path A: tick B9 and move on to C1. Path B: create the configuration (§3.1), then §3.2 in one `F5:` commit, then `node scripts/verify.mjs`.
3. Deploy with the other Part C steps, set `META_LEAD_CONFIG_ID` in production next to the other `META_*`, run L1 and L2.
4. Optional §3.4, then record E1b videos.

## 7 · Build status (checked 2026-11-30)

| Item | State |
|---|---|
| `META_LEAD_CONFIG_ID` in `api/src/lib/env.ts` (+ `MetaEnv.leadConfigId`), api only, outside the all-or-none group | **Done**, `25e61fc` on `origin/master` |
| `loginUrl(..., configId?)`: `config_id` + `override_default_response_type=true` instead of `scope`; no id keeps the scope URL | **Done** |
| `metaStart` passes `cfg.meta?.leadConfigId` | **Done** |
| Tests (env accepts numeric / rejects `abc` / unset ok; URL has `config_id`, no `scope`, keeps `state` and `redirect_uri`) | **Done** |
| `.env.example`, `.env.production.example`, `ENVIRONMENTS.md`, setup log | **Done** |
| §3.3 token-exchange tolerance | Not built, only if the first real connect needs it |
| §3.4 permission check (`permissions_missing`) | Not built, own commit, tell John first |
| Step 0 dashboard check, result in the setup log | **Open** (Meta dashboard, not verifiable from the repo) |
| Meta: second Login for Business configuration (user token, four permissions, redirect URI) | **Open** |
| `META_LEAD_CONFIG_ID` set on the production api, api redeployed | **Open** |
| L1 connect as app-role user, L2 test lead in 30 s | **Open** |

