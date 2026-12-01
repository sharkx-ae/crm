# Meta go-live guide: WhatsApp (F3), Lead Ads (F5) and conversion feedback (F11)

Revision 3, 30 Nov 2026 (adds conversion feedback: Meta Conversions API F11a and Google Data Manager F11b, Parts A7, D3 and the rows marked **New (F11)**). Revision 2, 29 Nov 2026. Replaces the PDF "SHARKX-WhatsApp-Go-Live-Guide" (28 Nov): same Parts A to F, corrected for what was built since (F3b history sync, F5 Lead Ads, R2 single language, F14b hub), with Lead Ads added. For the developer. **No secrets here or in git:** keys, tokens, the app secret and phone/account IDs live in the password manager and Railway.

Companion files: [F3a-meta-setup-log.md](F3a-meta-setup-log.md) (dated status and ticks), [../ENVIRONMENTS.md](../ENVIRONMENTS.md) (every variable per service), [F5-F6-technical-plan.md](F5-F6-technical-plan.md), [F3b-technical-plan.md](F3b-technical-plan.md).

**Goal.** A client connects its WhatsApp Business app number by QR (Coexistence), several numbers per client, and the chats reach the CRM with six months of history; a client's Facebook or Instagram lead forms deliver leads in seconds. Both products use **one Meta app ("SHARKX CRM")** and **one webhook callback**. Conversion feedback sends each marked lead (MQL, SQL, Not qualified) back to Meta and to Google Ads so the ad platforms learn which leads were good; it uses each client's own Events Manager dataset and Google Ads account, not the SHARKX CRM app. Code for all three is on `master` and verified only on hand-built fixtures: nothing has run against real Meta or real Google yet.

Tags: DONE, TO DO (you can start), WAITING (someone else), BLOCKED (cannot start yet), CHECK (confirm it).

## The gates

| Gate | What | State (28 to 29 Nov) |
|---|---|---|
| 1 Business verification | SharkX L.L.C-FZ at Meta | In review, not Verified. Gates everything below |
| 2 Tech Provider | Independent; needs Gate 1, then App Review | Started |
| 3 App Review | WhatsApp: 2 permissions. Lead Ads: 4 permissions. **Conversion feedback needs none:** it uses a token the client generates in its own Events Manager (Meta) and the Data Manager scope granted in the Google connect (Google) | Not started |
| 4 A real phone and a real Page | WhatsApp Business app number 7+ days old; a Page with a lead form | Not available yet |

## Part A. SHARKX confirms (send them this table)

| # | Status | Where | What | Who |
|---|---|---|---|---|
| A1 | WAITING | business.facebook.com/settings, Security Center | Verification is In review; watch the submitter's email, reply to document requests the same day; send a screenshot when it shows Verified | SHARKX admin |
| A2 | DONE | Business Settings, Users, People | Conalytic developer's account (and admin@conalytic.com) added as Full control (Admin) | SHARKX admin |
| A3 | CHECK | Business Settings, Brand Safety, Domains | Company domain added and Verified | SHARKX admin |
| A4 | WAITING | SHARKX website | Three live pages: Privacy policy, Terms of service, Data-deletion instructions. Needed by the app settings **and by both App Reviews** | SHARKX |
| A5 | WAITING | Written reply | Production web address (e.g. `app.<domain>`) and api address; testers' Facebook account names; pilot client and its WhatsApp Business app number with the owner available for a live session | SHARKX product owner |
| A6 | WAITING | Written reply | **Lead Ads:** each pilot client's Facebook Page, a person with full control of the Page and lead access in the client's Business settings, a live lead form, and permission for us to request the four Lead Ads permissions on SHARKX's behalf | SHARKX |
| A7 | WAITING | Written reply | **New (F11).** Per pilot client: (1) the **Meta dataset (Pixel) id** and an **access token** generated in Events Manager, Settings, Conversions API, Generate access token, by someone with access to that dataset; (2) the **Google Ads customer ID** (10 digits) and the **conversion action ID** for each status to send (the action must be type "Import from clicks"), and whether the Google login used to connect has direct access to that account or only through a manager account (we do not send a login account yet); (3) which statuses to send (default: New, MQL and SQL on, Not qualified off). Tokens go to us in the password manager, never by email or chat | SHARKX |

## Part B. Create and configure the Meta app (developers.facebook.com)

| # | Status | Where | Do this |
|---|---|---|---|
| B1 | DONE | My Apps, Create App | Name "SHARKX CRM", Business SharkX L.L.C-FZ, use case *Connect with customers through WhatsApp*. Lead Ads is added as its own use case in B8 |
| B2 | DONE | Use cases, left menu | `whatsapp_business_management` and `whatsapp_business_messaging` added (Ready for testing; do not "Add to App Review" yet). Meta test number claimed; IDs and token in the password manager. Still to do: add your own phone as recipient, send the test message |
| B3 | TO DO | App settings, Basic | App domains (production web host), Privacy, Terms, User data deletion URLs (A4), a category. Copy App ID and App secret (Show) into the password manager |
| B4 | TO DO | App settings, Advanced | Turn **Require app secret** on. Our Graph calls send `appsecret_proof`, so both products keep working. **New (F11):** the Conversions API call sends it too when `META_APP_SECRET` is set, but a dataset token generated in Events Manager is not issued to our app, so Meta may refuse the proof ("Invalid appsecret_proof"): see Part F and D3 |
| B5 | WAITING | Customize, Become a Partner, Become Tech Provider | Independent Tech Provider. Step 1 verification (In review), step 2 App Review. SHARKX confirms the Terms accepted for SharkX L.L.C-FZ. Coexistence needs this status |
| B6 | BLOCKED | Facebook Login for Business, Settings | JavaScript SDK login on. Allowed Domains for the SDK: the production web host. **Valid OAuth Redirect URIs: the production web origin, and the exact URL `https://<web>/api/oauth/meta/callback` (needed by Lead Ads)**. HTTPS only |
| B7 | BLOCKED | Facebook Login for Business, Configurations, Create | Only the "General" variation is offered and the choice cannot be changed later: do not create it. Look again after Tech Provider onboarding or verification completes. Then variation Embedded Signup, products Cloud API and WhatsApp Business app onboarding, permissions `whatsapp_business_management` and `whatsapp_business_messaging`. Copy the Configuration ID (`META_ES_CONFIG_ID`) |
| B8 | TO DO | Use cases, Add use case (Lead Ads) | **New.** Add the lead-ads use case on its own. Do not request permissions yet |
| B9 | CHECK | App dashboard | **New, do first, may block Lead Ads.** Our Lead Ads connect link is the classic Facebook Login dialog with a `scope` list (`loginUrl` in `api/src/modules/integrations/meta/graph.ts`). The app has *Facebook Login for Business*, which works from a configuration id and, as far as we know, ignores `scope`. Check whether classic **Facebook Login** can be added to this app and returns a token with the Page permissions in dev mode. If not, the connect step needs a code change (a second configuration id). Settle this before recording any Lead Ads review video |

## Part C. Production setup (Railway and the repo)

| # | Status | Where | Do this |
|---|---|---|---|
| C1 | TO DO | Your terminal | `TOKEN_ENC_KEY`: `node -e "console.log('k1:'+require('node:crypto').randomBytes(32).toString('base64'))"`. `META_WEBHOOK_VERIFY_TOKEN`: `openssl rand -base64 32`. A different `TOKEN_ENC_KEY` on staging and production. Keys live only in Railway |
| C2 | TO DO | Railway, production, each service, Variables | Set the table below, then redeploy api, worker and web. **Leave every `META_*` unset on staging** (Meta allows one callback per app; platform checks run in production only), **except `META_CAPI_TEST_EVENT_CODE`, which belongs on staging only** (the Test events code for D3; never on production). The worker also needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (all or none) to send conversions to Google |
| C3 | TO DO | GitHub | Open the release PR `master` to `main`, merge it (never push to `main`), let Railway deploy. **Nine migrations (0005 to 0013) run on the api's first boot.** 0013 (F11) adds four default conversion-mapping rows to every existing client; a client with no dataset yet has its marks skipped as "no dataset" and a skipped row is final, so set a client's dataset (A7) before its leads are marked. Before deploying, check production has no empty values for `wa_numbers.phone_number_id`, `wa_numbers.waba_id`, `integration_tokens.account_ref` (migration 0005 makes them `NOT NULL`). Check `https://<api>/health` and the web `/api/health` |
| C4 | TO DO | Meta, WhatsApp, Configuration, Webhook | Callback `https://<production api>/webhooks/meta`, verify token = `META_WEBHOOK_VERIFY_TOKEN`, Verify and save (proves F3.2). Subscribe `messages`, `account_update`, `history`, `smb_app_state_sync`, `smb_message_echoes` |
| C5 | TO DO | Meta, Webhooks, object **Page** | **New.** Same callback URL and verify token, subscribe the field **`leadgen`**. (We also subscribe each client Page to the app when it connects) |

Variables (api / worker / web). Full matrix: [ENVIRONMENTS.md](../ENVIRONMENTS.md#release-2-every-variable-per-service).

| Variable | api | worker | web | Value |
|---|---|---|---|---|
| `TOKEN_ENC_KEY` | yes | yes | | from C1, **required on production and staging**; same on api and worker |
| `META_APP_ID` | yes | yes | yes | B3 App ID |
| `META_APP_SECRET` | yes | yes | | B3 App secret |
| `META_WEBHOOK_VERIFY_TOKEN` | yes | | | C1 |
| `META_GRAPH_VERSION` | yes | yes | yes | `v27.0`, identical everywhere |
| `META_ES_CONFIG_ID` | | | yes | B7 Configuration ID (set `META_APP_ID` and this together on web, only once B7 exists) |
| `META_ONBOARDING_LIMITED` | yes | | | `true` until Meta confirms access verification (E3) |
| `APP_URL` | yes | **yes (new, F8b)** | yes | public web URL; the worker needs it for reminder emails |
| `API_PUBLIC_URL` | **yes (new)** | | | public api URL; needed once Lead Ads or Google is turned on |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | **yes (new, F11b)** | | both or neither; the worker refreshes the client's Google token to send conversions |
| `META_CAPI_TEST_EVENT_CODE` | yes | yes | | **staging only, optional (F11a).** Events Manager, Test events code. Ignored unless `APP_ENV=staging`; never set on production |

## Part D. Test with a real phone, app in dev mode (WhatsApp)

Phone rules: WhatsApp Business app (not regular WhatsApp), version 2.24.17 or later, number in active use 7+ days, not linked to another provider, supported country. The owner must be present with the phone. History must be approved within 24 hours of connecting. The app must be opened about every 13 to 14 days or the link drops. Groups are not synced.

| # | Status | Where | Do this |
|---|---|---|---|
| D1 | TO DO | Meta, App roles, Roles | Add each tester's Facebook account as Tester or Developer; they accept. Until App Review passes only these people can complete the connect flow, including the client's owner. **Lead Ads testers also need to be admin of a test Page with a lead form** |
| D2 | BLOCKED | CRM (production), super admin | Create a client "SHARKX test". Open **`/p/<client id>/integrations`** (the Integrations item is in the menu now; there is no `/en` prefix any more). Never test on a real client |
| D3 | BLOCKED | Same page | Needs B5. Connect a WhatsApp number: log in, choose the SHARKX portfolio, scan the QR in the WhatsApp Business app, approve, allow chat history. The number shows "Not started", then history syncing |
| D4 | BLOCKED | Checks | Connect a second number to the same client. Connect the same number to a second test client: "already connected to another client". Send a message to the number: a row arrives in `webhook_events` (Railway console, SELECT only). Cancel the window: neutral message |
| D5 | BLOCKED | **F3b real checks (new)** | After D3, confirm each on real Meta: (1) history arrives and the sync state reaches done within 24 h of connecting; (2) a new customer message **and** an owner reply (echo) are each stored once; (3) the chat is linked to the right contact and lead; (4) a message that arrives before the lead exists links when the lead appears; (5) unlink or disconnect the number in WhatsApp: the number shows Needs attention and **one** alert email goes to `ALERT_EMAIL`; reconnect clears it; (6) the `meta.sweep` job and the worker log show no stuck webhook rows. Record what differs from the assumptions ledger (F3b plan §0) |
| D6 | BLOCKED | Copy-back | Copy real webhook payloads (messages, history chunk, echo, account_update) into `api/tests/fixtures/whatsapp` with phone numbers, names and message text replaced by fake values. Update the F3b plan's assumptions ledger. Clean up the test numbers. Then mark F3.3, F3.4 and F3.8 done in the tracker |

## Part D2. Test Lead Ads with a real Page (dev mode)

| # | Status | Where | Do this |
|---|---|---|---|
| L1 | BLOCKED (B9) | CRM, SHARKX test client, Integrations | Connect Meta Lead Ads as an app-role user: Facebook sign-in, choose the Page and the form, check the field mapping. A person who is not Tester or Developer cannot connect until App Review passes |
| L2 | BLOCKED | developers.facebook.com, Tools, **Lead Ads Testing Tool** | Send a test lead for that Page and form. It must appear in the CRM within 30 seconds and be flagged as a test lead. Confirm the dummy-value marker text and re-record `api/tests/fixtures/meta/` (open items in the F5 plan §12) |
| L3 | BLOCKED | Same | Confirm a Page token still works after days (we assume it does not expire); try a deleted lead and a revoked token to learn the real Graph error codes. Update the fixtures |
| L4 | BLOCKED | Pilot client | One real ad lead from a pilot client's Page, end to end |

## Part D3. Conversion feedback with real accounts (F11a Meta, F11b Google), new

Nothing here has run against real Meta or Google. Do it on **staging** with a test client and a client dataset or Ads account you control. Every ⚑ is an assumption in the code that Meta or Google has not confirmed.

| # | Status | Where | Do this |
|---|---|---|---|
| CV1 | BLOCKED (A7) | Railway staging, api and worker | Set `META_CAPI_TEST_EVENT_CODE` from Events Manager, Test events. Save the dataset id and token for the test client (staff route `PUT /projects/<id>/conversion/meta-dataset`; there is no screen for it yet) |
| CV2 | BLOCKED | CRM, SHARKX test client, Settings, Conversion feedback | Mark a test-client lead MQL (a real, non-test lead with a phone or email). Within a minute the log shows Sent. In Events Manager, Test events, the event appears with the mapped name. Check: ⚑ the answer always contains `events_received` (if not, every send would retry: loosen the check); ⚑ `lead_event_source` free text; ⚑ `fbc` built from a bare `fbclid`; ⚑ `appsecret_proof` accepted (if Meta answers "Invalid appsecret_proof", drop the proof for this call); ⚑ the retryable error codes (1, 2, 4, 17, 32, 341, 613, 80004) |
| CV3 | BLOCKED | Same | Mark the same lead SQL, then MQL again: three events in order, each once. Resend the same `event_id` by hand: ⚑ Meta drops it (de-duplication on `event_id` plus event name). Try an event over 7 days old: ⚑ refused (we fail it without calling Meta) |
| CV4 | BLOCKED | Google Ads, Tools, Conversions | Make a conversion action of type Import from clicks. In the CRM Google card the Ads customer ID is saved; in Settings, Conversion feedback, the action ID is set on a status. A call with `validateOnly` first (a developer step, not in the CRM): ⚑ read the real error shape, how a missing conversion action is reported (we look for `CONVERSION_ACTION` in the text), the oldest accepted event, `eventSource` OTHER vs WEB, the missing `consent`, and Gmail dot stripping before hashing |
| CV5 | BLOCKED | CRM and Google Ads | Mark a Google lead (with a gclid) and a lead with only an email. Each shows Sent; the conversion appears in Google Ads, Conversions, after Google's delay. Mark again: Google keeps the first event per transaction id |
| CV6 | BLOCKED | Copy-back | Replace the hand-built answers in `api/tests/fixtures/meta-capi` and `api/tests/fixtures/google-dm` with real ones (fake ids, phones, emails, tokens), fix the ⚑ comments in `meta-capi.ts` and `google/data-manager.ts`, then set tracker F11.2 and F11.3 to done. Remove the test event code from staging when finished |

## Part E. App Review and going Live

| # | Status | Where | Do this |
|---|---|---|---|
| E1 | BLOCKED | Tech Provider page, App Review (**WhatsApp**) | Needs Verified. Meta asks for video that you can send messages and manage templates; our CRM is read-only and never sends, so this is an open question: read "Record video documentation" first. Likely a demo with Meta's own tools (test number, API Setup, a template in WhatsApp Manager) plus the connect flow from D3. Do not build sending into the CRM |
| E1b | BLOCKED | App Review (**Lead Ads**) | **New.** Request `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement`, one screen recording per permission: connect a Page in the CRM, choose a form, a lead arriving. Add `business_management` only if Review or a real connect asks for it. Needs Verified, A4 pages, and a working B9 |
| E2 | BLOCKED | Meta, top bar | When review passes and the A4 pages are live, switch the app from Development to **Live** |
| E3 | BLOCKED | Railway, production | Only after Meta confirms access verification: delete `META_ONBOARDING_LIMITED` on the api (until then the card shows the limit notice, about 10 new connections a week) |
| E4 | BLOCKED | Repo | **New.** After D5 and L2 to L4 pass, change `release` to `'live'` for `whatsapp` and `meta` in `api/src/modules/integrations/hub/registry.ts` and ship it as a normal `master` to `main` release. Until then the cards keep "Fixture-verified" |

## Part F. If something fails

| Symptom | Likely cause and fix |
|---|---|
| Verify and save fails | Wrong or missing `META_APP_ID` / `META_APP_SECRET` / `META_WEBHOOK_VERIFY_TOKEN` on the api (the route then answers 404), token typed differently, callback is the staging address, or the api is not deployed. Check `/health` and the api log |
| Card says "waiting for Meta approval" | A Meta variable is missing on the web (`META_APP_ID`, `META_ES_CONFIG_ID`) or on the api, or `TOKEN_ENC_KEY` is unset |
| Meta window blocked or "domain not allowed" | B6: the production web origin must be in Allowed Domains and Redirect URIs, exactly, HTTPS |
| Meta error in the window (e.g. 3441077) | Usually the number is under 7 days old, is on regular WhatsApp, or the app is below 2.24.17 |
| "Meta did not confirm access" | The person is not a tester/developer (D1), or the Tech Provider step (B5) is not finished |
| Lead Ads login dialog errors or returns no Page permissions | B9: the app has Facebook Login for Business only; the classic scope dialog needs the classic product or a configuration id |
| Lead Ads: Page connects but no lead arrives | C5 missing (Page object `leadgen` not subscribed), the Page is not subscribed to the app (reconnect), or the Page connection was made by someone without lead access |
| Messages stored but never appear / history missing | Worker not running (check the `worker` service log for `queues registered`), or `wa.history.sync` not requested within 24 h: reconnect the number |
| Conversion log: "No Meta dataset set up" (New, F11) | The client has no dataset saved (A7, CV1), or `TOKEN_ENC_KEY` is unset on the worker. A skipped row is final: mark the lead again after fixing |
| Conversion log: Meta refused it (http_400…), or the Events Manager shows nothing (New, F11) | Dataset id or token wrong or for another dataset; on 190 the token is revoked. "Invalid appsecret_proof": remove the proof from the Conversions API call. Check `APP_ENV` and `META_CAPI_TEST_EVENT_CODE` on staging; on production the code is never sent |
| Conversion log: Google "No Google Ads account set up" or "No Google conversion action set" (New, F11) | The Google card has no Ads customer ID, Google is not connected, `GOOGLE_CLIENT_ID/SECRET` is missing on the worker, or the status has no conversion action ID in Settings |
| Conversion log: "Conversion action not found in Google Ads", "Google access was removed" (New, F11) | The action ID belongs to another account or is not Import from clicks; the grant was revoked: reconnect Google in the hub |
| Conversion log: Too old (New, F11) | The event is over 7 days old (Meta). It is final; nothing is sent |
| Reminder emails fail | `APP_URL` is missing on the worker (the `task.reminder` job fails and alerts) |

Sources: F3a and F3b technical plans, F5/F6 plan, Meta Embedded Signup, Coexistence, webhook and Lead Ads documentation as checked on 25 to 28 Nov 2026, SHARKX Admin Requirements (20 Nov 2026). **Real Meta and Google behaviour is unverified until C4, D3 to D6, L1 to L4 and CV1 to CV6 pass.**
