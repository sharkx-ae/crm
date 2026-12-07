/*
  Meta go-live checklist DATA. Edit only this file; meta-go-live.html renders it.
  Source: SHARKX-Meta-Go-Live-Guide-v2.pdf (rev 2, 29 Nov 2026) and docs/specs/F3-F5-meta-go-live-guide.md.

  To update a step: change its `status` (and add a short `note`), then add a line to `log`.
  status: "done" | "todo" | "waiting" | "blocked" | "check"
    done     finished and confirmed
    todo     you can start now
    waiting  someone else has to act (SHARKX, Meta)
    blocked  cannot start until another step is done (see `after`)
    check    confirm it (may turn into a code change)
  NEVER put keys, tokens, app secret, phone number ids or account ids in this file. They live in the password manager and Railway.
*/
window.META_GO_LIVE = {
  "updated": "2026-12-07",
  "title": "Go-live: outside-the-code work for every connector",
  "intro": "This page tracks only work done outside the code: platform dashboards, approvals, Railway, and what SHARKX or clients must provide. Meta (one app, one webhook callback) serves WhatsApp and Lead Ads. Google is built; TikTok, LinkedIn and Snapchat are not built yet. Everything built is verified on fixtures only; nothing has run against a real platform. Parts G to J were researched on 2026-12-01; items marked (check) rest on third-party sources or memory and must be confirmed in the platform's own docs.",
  "glance": [
    ["Meta Lead Ads (F5)", "Built and verified on production with a real Testing Tool lead (2026-12-07). App is Live.", "App Review for 4 permissions (clips and descriptions, E1b), one real pilot-client lead (L4), then the release flag (E4)", "App Review, and a pilot client Page admin"],
    ["WhatsApp (F3)", "Built (100%), fixture-verified", "Tech Provider (B5), Embedded Signup configuration (B7), real Business-app number, App Review", "Tech Provider step 2 (business verification done)"],
    ["Google Ads and YouTube lead forms (F6)", "Built (100%), fixture-verified. Conversion feedback to Google (F11.3) at 85%", "Google Cloud OAuth client, consent screen publish and verification, client Ads admin pastes a webhook URL and key into each form", "Google OAuth verification, and a client Google Ads admin"],
    ["TikTok (F9.2)", "Not built (0%)", "Developer app and approval, advertiser authorisation", "Approval terms unclear"],
    ["LinkedIn (F9.3)", "Not built (0%)", "Ads Lead Sync API access application (separate from the Advertising API)", "LinkedIn decides, no response time promised"],
    ["Snapchat (F9.4)", "Not built (0%)", "OAuth app from Business Manager, client id allowlisted by Snap, Organization Admin of the client", "Needs a Snap contact for allowlisting"]
  ],
  "log": [
    ["2026-12-07", "L2 done: real Testing Tool lead arrived in the CRM. Cause of the earlier failure: production was at migration 0013, so projects.round_robin did not exist and every webhook.process job failed. A redeploy of the api did not migrate until Settings, Deploy, Pre-deploy Command was set to pnpm db:migrate; then 0014 and 0015 applied. CHECK before every release: the api deployment log shows migrations applied, and drizzle.__drizzle_migrations top row matches the newest journal entry. The worker now logs a redacted reason on failed attempts (F1.7)."],
    ["2026-12-07", "L5 done: SHARKX CRM published (Live) from the left menu, Publish. Meta said all required app settings were complete; App Review was not needed. Unpublish button is now shown. Next: L2 (Testing Tool, Delete lead, Create lead, Track status)."],
    ["2026-12-07", "STATE (Meta Lead Ads): connect works end to end up to delivery. Verified today: Page SHARKX subscribed to SHARKX CRM for leadgen; Leads Access open; callback https://api.tech.sharkx.ae/webhooks/meta rejects bad tokens (403) and unsigned posts (401); a Meta Test event returned 200 and the worker processed it. Blocker: the app is in Development, so real and Testing Tool leads stay Pending (L5). Videos: WhatsApp video 1 and video 2 recorded and checked; Lead Ads clips need L2 first."],
    ["2026-12-07", "GAPS found: (1) no Disconnect for Meta, a form can sit on a stale test client and block another (global unique key); (2) after Facebook the card shows Continue instead of opening the next step, by design but easy to miss (hub-grid.tsx pending/resume); (3) master is 71 commits ahead of origin/main (release PR master to main not done; the home page branch went to main separately and main is not merged back); (4) pages_manage_ads shows in the grant screen: check the Lead Ads configuration (B9) against the four permissions we request."],
    ["2026-12-07", "PLAN: L5 go Live; L2 test lead arrives; record Lead Ads clips (one take: Edit settings shows permissions, Page list, forms, fields, Testing Tool, lead arriving, Track status Success); L6 Disconnect and auto-open step as a spec (owner first); then submit App Review for the 6 permissions; WhatsApp D1 to D6 and B7; release PR master to main; E3 and E4 production."],
    ["2026-12-06", "WhatsApp App Review evidence: video 1 (API Setup send, message arriving on WhatsApp Web) and video 2 (template created and submitted in WhatsApp Manager, In review) recorded and checked. Postman API Setup collection run: Subscribe to your WABA and Get Phone Number ID returned 200; the run also deregistered the test number by mistake (Register/Deregister were not unticked), harmless for review, re-register only if a send test is needed. Written descriptions drafted in docs/meta-app-review-whatsapp.md. Waiting for the API test-call counters (up to 24 h), then submit. Lesson: untick Register, Deregister and Delete requests in the Postman Runner, and never paste headers or tokens."],
    ["2026-12-06", "Public home page live at https://tech.sharkx.ae/ (branch home-public-page merged to main, spec docs/specs/public-home.md). It describes the app and links to /privacy and /terms, as Google verification and Meta App Review ask. master still needs main merged back."],
    ["2026-12-05", "NEXT (WhatsApp): 1) run the Postman API test calls (data takes up to 24 h to show); 2) record video 1: API Setup cURL to own phone, message arriving; 3) record video 2: create and save a template in WhatsApp Manager; 4) write one description per permission (read-only CRM, no sending); 5) submit the 6 permissions only; 6) in parallel ask Onboarding support if a read-only platform is fine; 7) D1 testers and a real Business-app number (7+ days old) for D3. Then B7, D2 to D6, E2 to E4."],
    ["2026-12-05", "DECISIONS: production domains tech.sharkx.ae (web) and api.tech.sharkx.ae (api); WhatsApp via Tech Provider with Coexistence; no demo page and no sending in the CRM; App Review lists only whatsapp_business_messaging, whatsapp_business_management, leads_retrieval, pages_manage_metadata, pages_show_list, pages_read_engagement; Meta webhook registered once on the new api domain."],
    ["2026-12-05", "App Review list trimmed to the 6 permissions we need (removed ads_management, ads_read, pages_manage_ads, business_management, Marketing API Access Tier). Nothing submitted yet. Decision: no demo page; use the API Setup cURL screen recording."],
    ["2026-12-05", "Decision: WhatsApp goes through Meta Tech Provider (B5, then B7 Embedded Signup with Coexistence), not dev-mode only. Recorded in ARCHITECTURE section 9. Production domains tech.sharkx.ae and api.tech.sharkx.ae recorded there too; .env.production.example files updated."],
    ["2026-12-05", "Custom domain live: tech.sharkx.ae (web) and api.tech.sharkx.ae (api) on Railway, DNS on Cloudflare, APP_URL and API_PUBLIC_URL switched and redeployed. B3 and B6 redone in Meta on the new domain. C4 and C5 done: webhook callback https://api.tech.sharkx.ae/webhooks/meta verified (200), Page leadgen subscribed. Still on the old Railway host: Google (G1, G2 redirect URI and Branding)."],
    ["2026-12-05", "C2 and C3 done, checked on Railway: Meta variables set on api and worker, production runs main f728401 with migrations 0005 to 0013, webhook route live (wrong verify token returns 403, unsigned post returns 401). C4 and C5 can start."],
    ["2026-12-05", "A1 done: Meta Business verification is Verified for SHARKX L.L.C FZ (use cases: Meta for Developers permissions, WhatsApp Business account). Gate 1 done; B5 (Tech Provider) can start. Still open: App Review, A4 pages, real phone and Page, and access verification (E3), which is separate."],
    ["2026-12-01", "Research added: Parts G (Google Ads and YouTube), H (TikTok), I (LinkedIn), J (Snapchat), platform summary and source list. TikTok, LinkedIn and Snapchat rest partly on third-party sources: confirm each (check) item."],
    ["2026-12-01", "B6 done on the temporary Railway web host: JS SDK login, allowed domain, redirect URIs incl. /api/oauth/meta/callback."],
    ["2026-12-01", "B3 done on the temporary Railway host: category, icon, app domain, Privacy, Terms and data-deletion URLs. Redo when the final domain is chosen. B6 unblocked for the same host."],
    ["2026-12-01", "C1 done: TOKEN_ENC_KEY (production and staging, different) and META_WEBHOOK_VERIFY_TOKEN generated and stored in the password manager."],
    ["2026-11-30", "B9 done in Meta: Lead Ads configuration created. Added the Page use case for pages_manage_metadata. Next: C2 sets META_LEAD_CONFIG_ID on the production api."],
    ["2026-11-30", "B8 done: use case \"Capture & manage ad leads with Marketing API\" added. No permissions requested."],
    ["2026-11-30", "B2 done: own phone added as recipient, test message sent."],
    ["2026-11-30", "B4 done: Require app secret is on."],
    ["2026-11-30", "B9: code ready, behind META_LEAD_CONFIG_ID (api only, production). Create the Lead Ads configuration, set the id, then run L1 and L2."],
    ["2026-11-30", "B9 code verified on master (25e61fc): env, loginUrl, metaStart, tests, docs. Open: Meta configuration, production variable, L1, L2."]
  ],
  "gates": [
    { "name": "1 · Business verification", "state": "Verified on 2026-12-05 for SHARKX L.L.C FZ, for both use cases: app permissions on Meta for Developers, and setting up a WhatsApp Business account.", "status": "done" },
    { "name": "2 · Tech Provider", "state": "Gate 1 is done. Start step 2 (App Review) in Become a Tech Provider.", "status": "todo" },
    { "name": "3 · App Review", "state": "WhatsApp: 2 permissions. Lead Ads: 4 permissions. Gate 1 is done; still needs the A4 pages, real tests (D3, L2) and screen recordings.", "status": "blocked" },
    { "name": "4 · A real phone and a real Page", "state": "WhatsApp Business app number 7+ days old; a Page with a lead form.", "status": "waiting" },
    { "name": "5 · Google OAuth verification", "state": "While the consent screen is in Testing, a client's Google connection expires after 7 days. Publish it, and complete verification if Google asks (about 3 to 5 business days, can be longer).", "status": "blocked" },
    { "name": "6 · TikTok, LinkedIn, Snapchat access", "state": "Each platform approves our app separately. LinkedIn and TikTok promise no response time. Code for all three is not built yet (F9).", "status": "waiting" }
  ],
  "parts": [
    {
      "key": "A",
      "title": "Part A · SHARKX confirms",
      "lead": "Send SHARKX the open rows of this part.",
      "items": [
        { "id": "A1", "status": "done", "who": "SHARKX admin", "where": "business.facebook.com/settings, Security Center", "what": "Business verification is Verified (originally verified 2026-12-05, SHARKX L.L.C FZ), for the use cases \"App requires access to permissions on Meta for Developers\" and \"Setting up a WhatsApp Business account\"." },
        { "id": "A2", "status": "done", "who": "SHARKX admin", "where": "Business Settings, Users, People", "what": "Developer account (and admin@conalytic.com) added as Full control (Admin)." },
        { "id": "A3", "status": "check", "who": "SHARKX admin", "where": "Business Settings, Brand Safety, Domains", "what": "Company domain added and Verified." },
        { "id": "A4", "status": "waiting", "who": "SHARKX", "where": "SHARKX website", "what": "Three live pages: Privacy policy, Terms of service, Data-deletion instructions. Needed by B3 and by both App Reviews.", "blocks": ["B3", "E1", "E1b", "E2"] },
        { "id": "A5", "status": "waiting", "who": "SHARKX product owner", "where": "Written reply", "what": "Production web address (app.<domain>) and api address; testers' Facebook account names; pilot client and its WhatsApp Business app number, owner available for a live session." },
        { "id": "A6", "status": "waiting", "who": "SHARKX", "where": "Written reply", "what": "Lead Ads: each pilot client's Facebook Page, a person with full control of the Page and lead access in the client's Business settings, a live lead form, and permission for us to request the four Lead Ads permissions on SHARKX's behalf." }
      ]
    },
    {
      "key": "B",
      "title": "Part B · Create and configure the Meta app",
      "lead": "developers.facebook.com",
      "items": [
        { "id": "B1", "status": "done", "who": "Dev", "where": "My Apps, Create App", "what": "App \"SHARKX CRM\", Business SharkX L.L.C-FZ, use case Connect with customers through WhatsApp." },
        { "id": "B2", "status": "done", "who": "Dev", "where": "Use cases, left menu", "what": "whatsapp_business_management and whatsapp_business_messaging added (Ready for testing). Meta test number claimed, own phone added as recipient, test message sent. IDs and token are in the password manager.", "note": "Do not click \"Add to App Review\" yet." },
        { "id": "B3", "status": "done", "who": "Dev", "where": "App settings, Basic", "what": "App domains (production web host), Privacy, Terms and User data deletion URLs (A4), a category. Copy App ID and App secret into the password manager.", "note": "App ID and secret saved, category and icon set, domain and Privacy URL entered on the temporary Railway host (pages live on the portal: /en/privacy, /en/terms, /en/privacy#deletion). Redo domain and URLs (and B6, C2, C4) when the final domain is chosen." },
        { "id": "B4", "status": "done", "who": "Dev", "where": "App settings, Advanced", "what": "Require app secret is on. Our Graph calls send appsecret_proof, so both products keep working." },
        { "id": "B5", "status": "todo", "who": "Dev + SHARKX", "where": "Customize, Become a Tech Provider", "what": "Independent Tech Provider. Step 1 verification is done (A1); step 2 is App Review. SHARKX confirms the Terms accepted for SharkX L.L.C-FZ. Coexistence needs this status.", "after": ["A1"] },
        { "id": "B6", "status": "done", "who": "Dev", "where": "Facebook Login for Business, Settings", "what": "JavaScript SDK login on. Allowed Domains: production web host. Valid OAuth Redirect URIs: the production web origin and exactly https://<web>/api/oauth/meta/callback (needed by Lead Ads). HTTPS only.", "note": "Done on the temporary Railway web host; redo when the final domain is chosen (A5)." },
        { "id": "B7", "status": "blocked", "who": "Dev", "where": "Facebook Login for Business, Configurations, Create", "what": "Only the \"General\" variation is offered and cannot be changed later: do not create it. After Tech Provider onboarding or verification, create variation Embedded Signup, products Cloud API and WhatsApp Business app onboarding, permissions whatsapp_business_management and whatsapp_business_messaging. Copy the Configuration ID (META_ES_CONFIG_ID).", "after": ["B5"] },
        { "id": "B8", "status": "done", "who": "Dev", "where": "Use cases, Add use case (Lead Ads)", "what": "Use case \"Capture & manage ad leads with Marketing API\" added on its own. No permissions requested yet.", "note": "Do not click \"Add to App Review\" yet." },
        { "id": "B9", "status": "done", "who": "Dev", "where": "Facebook Login for Business, Configurations, Create", "what": "Lead Ads configuration created (General variation, user access token, permissions pages_show_list, pages_manage_metadata, leads_retrieval, pages_read_engagement). The id is in the password manager and goes into META_LEAD_CONFIG_ID in C2.", "note": "Needed the \"Manage everything on your Page\" use case for pages_manage_metadata; it also attached business_management (left out of the configuration). Set the id on the production api only, then run L1 and L2. Plan: docs/specs/F5-B9-login-product-plan.md." }
      ]
    },
    {
      "key": "C",
      "title": "Part C · Production setup (Railway and the repo)",
      "lead": "Leave every META_* unset on staging: Meta allows one callback per app, so real platform checks run in production only.",
      "items": [
        { "id": "C1", "status": "done", "who": "Dev", "where": "Your terminal", "what": "Generate TOKEN_ENC_KEY: node -e \"console.log('k1:'+require('node:crypto').randomBytes(32).toString('base64'))\". Generate META_WEBHOOK_VERIFY_TOKEN: openssl rand -base64 32. A different TOKEN_ENC_KEY on staging and production. Keys live only in Railway and the password manager." },
        { "id": "C2", "status": "done", "who": "Dev", "where": "Railway, production, each service, Variables", "what": "Set the variable table below, Set the variable table below, then redeploy api, worker and web.", "after": ["C1", "B3"], "note": "Checked on Railway 2026-12-05 (names and lengths only): all set on production api and worker; TOKEN_ENC_KEY, app id and secret identical on both. META_APP_ID on web stays unset on purpose until B7 (set it with META_ES_CONFIG_ID)." },
        { "id": "C3", "status": "done", "who": "Dev", "where": "GitHub", "what": "Open the release PR master to main and merge it (never push to main). Six migrations (0005 to 0010) run on the api's first boot. Before deploying, check production has no empty wa_numbers.phone_number_id, wa_numbers.waba_id, integration_tokens.account_ref (migration 0005 makes them NOT NULL). Check https://<api>/health and web /api/health.", "after": ["C2"], "note": "Production deploys from main f728401 (PR #6, 2026-12-02), which holds migrations 0005 to 0013. Api and web health return 200. Migration state was confirmed by you; the database is internal-only so we did not query it. Newer master work (F12, migrations 0014 and 0015) is not released yet and is not needed for Meta." },
        { "id": "C4", "status": "done", "who": "Dev", "where": "Meta, WhatsApp, Configuration, Webhook", "what": "Callback https://<production api>/webhooks/meta, verify token = META_WEBHOOK_VERIFY_TOKEN, Verify and save (proves F3.2). Subscribe messages, account_update, history, smb_app_state_sync, smb_message_echoes.", "after": ["C3"], "note": "Verified 2026-12-05 on https://api.tech.sharkx.ae/webhooks/meta (api log shows Meta GET answered 200). Field subscriptions not re-checked from the log: confirm all five are on." },
        { "id": "C5", "status": "done", "who": "Dev", "where": "Meta, Webhooks, object Page", "what": "Same callback URL and verify token, subscribe the field leadgen. (We also subscribe each client Page to the app when it connects.)", "after": ["C3"], "note": "Done 2026-12-05 on the same callback: Page object, leadgen subscribed. No real lead has arrived yet (that is L2)." }
      ],
      "vars": [
        ["TOKEN_ENC_KEY", "yes", "yes", "", "From C1. Required on production and staging; same on api and worker."],
        ["META_APP_ID", "yes", "yes", "yes", "B3 App ID."],
        ["META_APP_SECRET", "yes", "yes", "", "B3 App secret."],
        ["META_WEBHOOK_VERIFY_TOKEN", "yes", "", "", "From C1."],
        ["META_GRAPH_VERSION", "yes", "yes", "yes", "v27.0, identical everywhere."],
        ["META_ES_CONFIG_ID", "", "", "yes", "B7 Configuration ID. Set META_APP_ID and this together on web, only once B7 exists."],
        ["META_LEAD_CONFIG_ID", "yes", "", "", "Lead Ads Login for Business configuration id; public. Optional. Production api only. Unset keeps the classic scope dialog."],
        ["META_ONBOARDING_LIMITED", "yes", "", "", "true until Meta confirms access verification (E3)."],
        ["APP_URL", "yes", "yes", "", "Public web URL; the worker needs it for reminder emails."],
        ["API_PUBLIC_URL", "yes", "", "", "Public api URL; needed once Lead Ads or Google is turned on."]
      ]
    },
    {
      "key": "D",
      "title": "Part D · Test WhatsApp with a real phone (dev mode)",
      "lead": "WhatsApp Business app (not regular WhatsApp) 2.24.17 or later, number in active use 7+ days, not linked to another provider, supported country. The owner must be present. Approve history within 24 hours. Open the app every 13 to 14 days or the link drops. Groups are not synced.",
      "items": [
        { "id": "D1", "status": "todo", "who": "Dev", "where": "Meta, App roles, Roles", "what": "Add each tester's Facebook account as Tester or Developer; they accept. Until App Review passes only these people can complete the connect flow, including the client's owner. Lead Ads testers must also be admin of a test Page with a lead form.", "after": ["A5"] },
        { "id": "D2", "status": "blocked", "who": "Dev (super admin)", "where": "CRM (production)", "what": "Create client \"SHARKX test\". Open /p/<client id>/integrations. Never test on a real client.", "after": ["C3"] },
        { "id": "D3", "status": "blocked", "who": "Dev + phone owner", "where": "Same page", "what": "Connect a WhatsApp number: log in, choose the SHARKX portfolio, scan the QR in the WhatsApp Business app, approve, allow chat history. Shows \"Not started\", then history syncing.", "after": ["B5", "B7", "D2"] },
        { "id": "D4", "status": "blocked", "who": "Dev", "where": "Checks", "what": "Connect a second number to the same client. Connect the same number to a second test client: \"already connected to another client\". Send a message: a row arrives in webhook_events (Railway console, SELECT only). Cancel the window: neutral message.", "after": ["D3"] },
        { "id": "D5", "status": "blocked", "who": "Dev", "where": "F3b real checks", "what": "On real Meta: (1) history arrives and sync reaches done within 24 h; (2) a customer message and an owner echo are each stored once; (3) chat linked to the right contact and lead; (4) a message before the lead exists links when the lead appears; (5) unlink the number in WhatsApp: Needs attention and one alert email to ALERT_EMAIL, reconnect clears it; (6) meta.sweep job and worker log show no stuck webhook rows. Record differences in the F3b plan assumptions ledger.", "after": ["D3"] },
        { "id": "D6", "status": "blocked", "who": "Dev", "where": "Copy-back", "what": "Copy real webhook payloads (messages, history chunk, echo, account_update) into api/tests/fixtures/whatsapp with phone numbers, names and message text replaced by fake values. Update the assumptions ledger. Clean up test numbers. Then mark F3.3, F3.4, F3.8 done in the tracker.", "after": ["D5"] }
      ]
    },
    {
      "key": "L",
      "title": "Part D2 · Test Lead Ads with a real Page (dev mode)",
      "lead": "",
      "items": [
        { "id": "L1", "status": "done", "who": "Dev", "where": "CRM, SHARKX test client, Integrations", "what": "Connect Meta Lead Ads as an app-role user: Facebook sign-in, choose the Page and the form, check the field mapping. Someone who is not Tester or Developer cannot connect until App Review passes.", "after": ["B9", "C5", "D1"], "note": "Done 2026-12-07 (Lumiere Aesthetics test client, Page SHARKX). Connect, Page list and form choice work. Incident: after removing the app grant at Facebook the Page list came back empty (Graph me/accounts empty although all permissions granted) until business_management was added in the Explorer and the list returned; cause unconfirmed, so if it repeats add business_management to the Lead Ads configuration (B9) and to App Review. Test clients can hold a form only once (global unique key): reset a stuck one in the database, there is no Disconnect button yet (see L6)." },
        { "id": "L2", "status": "done", "who": "Dev", "where": "developers.facebook.com, Tools, Lead Ads Testing Tool", "what": "Send a test lead. It must appear in the CRM within 30 seconds, flagged as a test lead. Confirm the dummy-value marker text and re-record api/tests/fixtures/meta/.", "after": ["L5"], "note": "Done 2026-12-07: Testing Tool lead reached Track status Success and appeared on the Lumiere Aesthetics Leads page (test lead, New, assigned by round robin). It first failed because production was missing migrations 0014 and 0015 (see log). Still to do: re-record api/tests/fixtures/meta/ from a real payload." },
        { "id": "L3", "status": "todo", "who": "Dev", "where": "Same", "what": "Confirm a Page token still works after days (assumed not to expire). Try a deleted lead and a revoked token to learn the real Graph error codes. Update the fixtures.", "after": ["L2"] },
        { "id": "L4", "status": "blocked", "who": "Dev + pilot client", "where": "Pilot client", "what": "One real ad lead from a pilot client's Page, end to end.", "after": ["L3", "A6"] },
        { "id": "L5", "status": "done", "who": "Dev", "where": "developers.facebook.com, app top bar, App mode", "what": "Switch SHARKX CRM from Development to Live so Meta delivers real leadgen webhooks. Needs privacy, terms and data-deletion URLs and a category (B3, done). Reversible. Then Delete lead and Create lead in the Testing Tool and watch Track status reach Success.", "after": ["B3", "C5"] },
        { "id": "L6", "status": "check", "who": "Dev", "where": "CRM, test client, Integrations (staging)", "what": "Disconnect for Meta (confirm dialog, deletes the stored token and forms, unsubscribes the Page, keeps every lead, one audit row) and a smoother connect flow (Choose Page opens by itself after Facebook, Back at every step, expired sign-in handled). Try it with a real Page: sign in and Choose Page opens by itself; Back at every step; Disconnect, then connect the same Page on a second test client. Spec: docs/specs/L6-meta-disconnect-and-connect-flow.md.", "after": ["L1"], "note": "Built and tested against fixtures 2026-12-07 (the privacy policy promises Disconnect). Needs one pass on a real Page: that Meta stops sending leads after Disconnect, and that the same Page and form connect to a second client." },
        { "id": "L7", "status": "todo", "who": "Dev", "where": "Playwright (web e2e)", "what": "Our side: no end-to-end test yet for Meta connect and Disconnect (Choose Page opening by itself, Back at each step, Disconnect with confirm).", "after": ["L6"] },
        { "id": "L8", "status": "todo", "who": "Dev, owner decides first", "where": "Lead engine (spec first)", "what": "Our side: a lead that arrives while its form is disconnected is skipped (lead_gone / unrouted), not replayed after a reconnect. Decide if that is acceptable or add a replay.", "after": ["L6"] },
        { "id": "L9", "status": "todo", "who": "Dev, owner decides first", "where": "Meta connect (spec first)", "what": "Our side: a Page shared by two clients. Disconnecting one client unsubscribes the Page for both. Decide the rule (refuse, warn, or count connections) before a real client does this.", "after": ["L6"] },
        { "id": "L10", "status": "todo", "who": "Dev", "where": "Repo, api/tests/fixtures/meta/", "what": "Our side: re-record the leadgen fixtures from the real payload now that one exists (replace ids and values with fakes). The real test lead text starts with the marker \"<test lead: dummy data for\", which the code already treats as a test lead.", "after": ["L2"] },
        { "id": "L11", "status": "todo", "who": "Dev", "where": "Railway, api, Settings, Deploy", "what": "Release check, found 2026-12-07: production stayed at migration 0013 while the code needed 0015, because the api pre-deploy migration was not running. Fixed by setting Pre-deploy Command to pnpm db:migrate in the dashboard. After every release confirm the api deploy log shows migrations applied and the newest drizzle.__drizzle_migrations row matches the journal. Also check the worker service for the same kind of setting drift." }
      ]
    },
    {
      "key": "E",
      "title": "Part E · App Review and going Live",
      "lead": "",
      "items": [
        { "id": "E1", "status": "blocked", "who": "Dev", "where": "Tech Provider page, App Review (WhatsApp)", "what": "Needs Verified. Meta asks for video that you can send messages and manage templates; our CRM is read-only and never sends, so this is an open question: read \"Record video documentation\" first. Likely a demo with Meta's own tools (test number, API Setup, a template in WhatsApp Manager) plus the connect flow from D3. Do not build sending into the CRM.", "after": ["A1", "A4", "D3"], "note": "Researched 2026-12-05 (Meta get-started-for-tech-providers page): a screen recording of the API Setup cURL sending to a test recipient number is accepted in lieu of your own app, so no demo page is needed. One clip per permission, each with a written description; screen recordings only; average review about 24 h; unnecessary permissions are a common rejection reason. Not stated by Meta: whether a read-only app is fine, so ask Onboarding support in parallel. Management video: create a template in WhatsApp Manager; run the Postman API test calls first (data can take 24 h to show). 2026-12-06: both videos recorded, Postman run done, descriptions in docs/meta-app-review-whatsapp.md; waiting for the test-call counters, then submit." },
        { "id": "E1b", "status": "todo", "who": "Dev", "where": "App Review (Lead Ads)", "what": "Request leads_retrieval, pages_manage_metadata, pages_show_list, pages_read_engagement, one screen recording per permission: connect a Page in the CRM, choose a form, a lead arriving. Add business_management only if Review or a real connect asks for it.", "after": ["A1", "A4", "B9", "L2"], "note": "Ready to record now that L2 passed (2026-12-07). One take: Edit settings permissions, Page list showing SHARKX, forms, fields, a Testing Tool lead, Track status Success, the lead in the CRM. The 4 descriptions are still to write. Open question: the Testing Tool warns Lead Access Manager is Enabled; confirm access is open to this app before recording. If me/accounts is empty again, add business_management to B9 and to App Review." },
        { "id": "E2", "status": "blocked", "who": "Dev", "where": "Meta, top bar", "what": "When review passes and the A4 pages are live, switch the app from Development to Live.", "after": ["E1", "E1b"], "note": "Done early on 2026-12-07 (see L5): the app is Live and App Review is still outstanding. Going Live does not have to wait for review: Meta delivers no real webhooks while the app is in Development (see L5). Roles (admin, developer, tester) keep working; only people without a role need Advanced access from App Review." },
        { "id": "E3", "status": "blocked", "who": "Dev", "where": "Railway, production", "what": "Only after Meta confirms access verification: delete META_ONBOARDING_LIMITED on the api (until then the card shows the limit notice, about 10 new connections a week).", "after": ["E2"] },
        { "id": "E4", "status": "blocked", "who": "Dev", "where": "Repo", "what": "After D5 and L2 to L4 pass, change release to 'live' for whatsapp and meta in api/src/modules/integrations/hub/registry.ts and ship it as a normal master to main release. Until then the cards keep \"Fixture-verified\".", "after": ["D5", "L4"] }
      ]
    },
    {
      "key": "G",
      "title": "Part G · Google Ads and YouTube lead forms (code built, F6; conversion feedback F11.3)",
      "lead": "YouTube leads are Google Ads lead form assets on Video campaigns, so they arrive through the same webhook as Search. No Google Ads developer token is needed. Google pushes each lead to our URL with a key; there is no pick-list of forms.",
      "items": [
        { "id": "G1", "status": "done", "who": "Dev", "where": "console.cloud.google.com, Google Auth Platform", "what": "Production project \"SHARKS CRM\" in the sharkx.ae organization (staging kept separate). Data Manager API enabled. Consent screen: External, app name SHARKX CRM, support and contact email, scopes openid, email (non-sensitive) and https://www.googleapis.com/auth/datamanager (sensitive; nothing restricted). Status Testing; SharkX staff added as test users.", "note": "Branding (home page, Privacy and Terms URLs, authorized domain) left empty on purpose: up.railway.app is on the Public Suffix List, so the Railway host is not a domain SharkX can verify. Fill Branding once on the final domain (ideally on sharkx.ae). Logo: the 120x120 red X icon (from web/public/brand/icon-red-white-x.png); Google shows it on the consent screen only after brand verification." },
        { "id": "G2", "status": "done", "who": "Dev", "where": "Google Auth Platform, Clients, Create client (Web application)", "what": "Web client \"SHARKX CRM web (production)\", no JavaScript origins, redirect URI https://web-production-94c552b4.up.railway.app/api/oauth/google/callback. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set on production api and worker (not web, not staging). Client ID and secret are in the password manager.", "after": ["G1"], "note": "On the final domain: add the new redirect URI and update APP_URL on the api; the client ID and secret stay the same. Remove the Railway URI only after the new one is tested." },
        { "id": "G3", "status": "blocked", "who": "Dev", "where": "Google Auth Platform, Verification centre, then Audience, Publish app", "what": "In Testing mode a refresh token expires after 7 days, so every client's Google connection would drop weekly, and only listed test users can connect. Google's Data Manager docs confirm the datamanager scope is sensitive, so OAuth app verification is required before external users connect (no security assessment: that is for restricted scopes only). Prepare: a home page on a verified domain with a visible link to the privacy policy (the same URL as on Branding), a written scope justification, and an unlisted English YouTube demo showing the full consent screen with the datamanager scope and the conversion feature that uses it. Submit in the Verification centre, then Publish. About 3 to 5 business days, longer if Google asks questions.", "after": ["G1", "A4"], "note": "Waiting for the final domain. Interim option if a real client must connect first: Publish without verification (tokens stop expiring, but users see an unverified-app warning and the app is capped at 100 users total)." },
        { "id": "G4", "status": "waiting", "who": "SHARKX and each client", "where": "Google Ads, each client's account", "what": "Per client: a Google Ads admin who can edit lead forms, the 10-digit customer ID, a live lead form asset. Google's lead form eligibility: good policy history, an eligible vertical (sensitive verticals are not eligible), a privacy policy link inside the form. Check each client's vertical (clinics, aesthetics, real estate) against Google's policy before promising leads.", "blocks": ["G7", "G8"] },
        { "id": "G5", "status": "check", "who": "Dev and SHARKX", "where": "Decision", "what": "Google Ads developer token: not needed for leads or conversion feedback (Data Manager only). It would only add a pick-list of accounts and forms in the wizard. Default: do not apply." },
        { "id": "G6", "status": "blocked", "who": "Dev", "where": "CRM, SHARKX test client, Integrations", "what": "Connect Google with a test user (add them under the consent screen's test users while it is in Testing). Type the customer ID. Copy the webhook URL and the key the wizard shows. A reconnect issues a new key, so it must be pasted into every form again.", "after": ["C3", "G2"] },
        { "id": "G7", "status": "blocked", "who": "Dev with a Google Ads admin", "where": "Google Ads, Assets, Lead form, Lead delivery (webhook)", "what": "Paste the URL and key into the form, press Send test data. The test arrives with dummy values and is_test true: confirm a test lead appears in the CRM. Re-record the payloads into api/tests/fixtures/google/. Wrong key must return 401 and store nothing.", "after": ["G6", "G4"] },
        { "id": "G8", "status": "blocked", "who": "Dev and client", "where": "Google Ads, live campaigns", "what": "One real lead for each form type: Search, YouTube (Video campaign). Demand Gen: (check) Google's Display and Video 360 help says lead forms are not supported on Demand Gen; the Google Ads side is unclear. If Demand Gen cannot carry a lead form, remove it from the wizard text.", "after": ["G7"] },
        { "id": "G9", "status": "blocked", "who": "Dev and client", "where": "Per client, Settings, Conversion feedback", "what": "Conversion feedback to Google (F11.3): per client the Google Ads customer ID and a conversion action of type UPLOAD_CLICKS; the connected Google user must have access to that account (through a manager account, the login account id is needed). Leads without a gclid are skipped. Confirm with one real lead marked MQL.", "after": ["G8"], "note": "Code is fixture-verified only (85%). The real Google call is the open item." },
        { "id": "G10", "status": "blocked", "who": "Dev", "where": "Repo", "what": "After G7 to G9 pass, change release to 'live' for google in api/src/modules/integrations/hub/registry.ts and ship it as a normal master to main release. Until then the card keeps its fixture badge.", "after": ["G9"] }
      ]
    },
    {
      "key": "H",
      "title": "Part H · TikTok lead forms (code NOT built, F9.2)",
      "lead": "No code exists yet. Do the access steps first because approval timing is unknown. Everything on TikTok's side rests on partial research: read TikTok's own docs before relying on a name or a step.",
      "items": [
        { "id": "T1", "status": "todo", "who": "Dev", "where": "business-api.tiktok.com portal", "what": "Register as a developer and create an app under SharkX's TikTok for Business account. Request the permission that reads leads (name unconfirmed). Set the redirect URI and the lead webhook callback <api>/webhooks/tiktok. Submit it for review with a read-only use case (we receive leads, we never post or manage ads). Copy app id and secret into the password manager.", "after": ["A4"], "note": "(check) ARCHITECTURE calls the approval terms unclear. Apply early; the review length is unknown." },
        { "id": "T2", "status": "waiting", "who": "SHARKX and each client", "where": "TikTok Ads Manager, Business Center", "what": "Per client: an ad account admin who can authorise our app, and a live Instant Form (Lead Generation) campaign. (check) TikTok's help ties lead collection to a Verified Business Account: confirm whether the client's account needs it." },
        { "id": "T3", "status": "check", "who": "Dev", "where": "TikTok docs, then spec F9a", "what": "Read the official lead pages once. TikTok documents two ways to get leads: subscribe to a lead webhook (near real time) or create an asynchronous download task; test-lead endpoints exist. Confirm the event name, how a delivery is signed, the exact scope, and then decide webhook or polling for the F9a spec." },
        { "id": "T4", "status": "blocked", "who": "Dev", "where": "CRM, then TikTok", "what": "After the F9.2 code exists and the app is approved: connect a test advertiser, send a test lead, record the payload fixtures.", "after": ["T1", "T3"] },
        { "id": "T5", "status": "blocked", "who": "Dev and pilot client", "where": "Pilot client", "what": "One real TikTok lead end to end, then switch the card to live.", "after": ["T4", "T2"] }
      ]
    },
    {
      "key": "I",
      "title": "Part I · LinkedIn Lead Gen Forms (code NOT built, F9.3)",
      "lead": "LinkedIn decides and promises no response time. Lead Sync API is a separate programme from the Advertising API: having one does not give the other. If an application is rejected, that app cannot reapply: a new app and a new request are needed, so prepare it carefully.",
      "items": [
        { "id": "LI1", "status": "todo", "who": "Dev and a SharkX Page admin", "where": "linkedin.com/developers, Create app", "what": "Create an app tied to SharkX's LinkedIn Company Page, and have the Page admin verify the app against that Page. LinkedIn requires the app to be verified by a Page of the same organisation." },
        { "id": "LI2", "status": "blocked", "who": "Dev", "where": "App, Products tab", "what": "Add Ads Lead Sync API and complete the access form: read-only sync of Lead Gen Form responses for clients, our privacy and terms URLs, company details. Permission needed: r_marketing_leadgen_automation. Approval needs an approved use case and compliance with LinkedIn's terms and security requirements.", "after": ["LI1", "A4"], "note": "(check) A registered legal entity or extra documents may be asked for; the research did not find a list." },
        { "id": "LI3", "status": "check", "who": "Dev", "where": "LinkedIn docs, Integration Requirements for the Ads Lead Sync Program", "what": "Read it before building. Our design is polling, with notifications if LinkedIn grants them. LinkedIn also has a newer Lead Sync API that covers both sponsored and organic forms: confirm which one the F9.3 spec should target." },
        { "id": "LI4", "status": "waiting", "who": "SHARKX and each client", "where": "LinkedIn Campaign Manager", "what": "Per client: the ad account, a person whose role allows reading Lead Gen Form responses, and live Lead Gen Form ads. (check) Exact role names are not confirmed." },
        { "id": "LI5", "status": "blocked", "who": "Dev", "where": "CRM, then LinkedIn", "what": "After the F9.3 code exists and access is granted: connect a test ad account, pull a test lead, record fixtures.", "after": ["LI2", "LI3"] },
        { "id": "LI6", "status": "blocked", "who": "Dev and pilot client", "where": "Pilot client", "what": "One real LinkedIn lead end to end, then switch the card to live.", "after": ["LI5", "LI4"] }
      ]
    },
    {
      "key": "J",
      "title": "Part J · Snapchat lead ads (code NOT built, F9.4)",
      "lead": "Snap allowlists each OAuth app by hand, so we need a Snap contact. Webhook details below come from third-party sources only.",
      "items": [
        { "id": "S1", "status": "todo", "who": "Dev with a SharkX Organization Admin", "where": "Snap Business Manager, Business Details, OAuth Apps", "what": "Create or confirm the business account. Create the OAuth app in Business Manager, not in the Developer Portal. Set the redirect URI and request the Marketing API scope. The client secret is shown once: store it straight in the password manager." },
        { "id": "S2", "status": "blocked", "who": "Dev", "where": "Snap contact", "what": "Send the app's client id (never the secret) to a Snap contact so the app is allowlisted for the Marketing API. We need a contact: SHARKX's Snap account rep, or Snap support.", "after": ["S1"], "note": "(check) Approval timeline after the client id is sent is not published." },
        { "id": "S3", "status": "waiting", "who": "SHARKX and each client", "where": "Snap Ads Manager", "what": "Per client: an Organization Admin of the Snap ad account connects (without it the connect fails with a clear message), and live Lead Generation ads." },
        { "id": "S4", "status": "check", "who": "Dev", "where": "Snap Lead Generation Ads guide, then spec F9b", "what": "Third-party sources say Snap webhooks cover lead forms only, one webhook per form, signed with HMAC-SHA256, and keep a lead for at most 30 days. Confirm in Snap's own docs, then decide webhook or polling. With a 30-day limit, polling is a safety net against a missed webhook." },
        { "id": "S5", "status": "blocked", "who": "Dev", "where": "CRM, then Snapchat", "what": "After the F9.4 code exists and the app is allowlisted: connect a test ad account, send a test lead, record fixtures.", "after": ["S2", "S4"] },
        { "id": "S6", "status": "blocked", "who": "Dev and pilot client", "where": "Pilot client", "what": "One real Snapchat lead end to end, then switch the card to live.", "after": ["S5", "S3"] }
      ]
    }
  ],
  "sources": [
    ["Google Ads webhook: testing", "https://developers.google.com/google-ads/webhook/docs/testing", "official"],
    ["Google Ads webhook: FAQ", "https://developers.google.com/google-ads/webhook/docs/faq", "official"],
    ["Google Ads: About lead form assets", "https://support.google.com/google-ads/answer/9423234", "official"],
    ["Google OAuth: sensitive scope verification", "https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification", "official"],
    ["Google Data Manager: OAuth app verification", "https://developers.google.com/data-manager/api/devguides/concepts/oauth-verification", "official"],
    ["Google Data Manager: events.ingest", "https://developers.google.com/data-manager/api/reference/rest/v1/events/ingest", "official"],
    ["LinkedIn: Getting access to Lead Sync API", "https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/getting-access-leadsync", "official"],
    ["LinkedIn: Integration requirements, Ads Lead Sync", "https://learn.microsoft.com/en-gb/linkedin/marketing/integrations/lead-sync/integration-requirements?view=li-lms-2023-07", "official"],
    ["Snap: Lead Generation Ads guide", "https://developers.snap.com/marketing-api/Ads-API/lead-generation-ads", "official, webhook details not shown"],
    ["Snap: Marketing API get started", "https://developers.snap.com/marketing-api/Public-Profile-API/GetStarted", "official"],
    ["TikTok API for Business portal", "https://business-api.tiktok.com/portal", "official, lead pages need reading"],
    ["TikTok Ads help: CRM integrations for Lead Generation", "https://ads.tiktok.com/help/article/available-crm-integrations-tiktok-lead-generation?lang=en", "official help"]
  ],
  "troubleshooting": [
    ["Verify and save fails", "Wrong or missing META_APP_ID / META_APP_SECRET / META_WEBHOOK_VERIFY_TOKEN on the api (the route then answers 404), token typed differently, callback is the staging address, or the api is not deployed. Check /health and the api log."],
    ["Card says \"waiting for Meta approval\"", "A Meta variable is missing on the web (META_APP_ID, META_ES_CONFIG_ID) or on the api, or TOKEN_ENC_KEY is unset."],
    ["Meta window blocked or \"domain not allowed\"", "B6: the production web origin must be in Allowed Domains and Redirect URIs, exactly, HTTPS."],
    ["Meta error in the window (e.g. 3441077)", "Usually the number is under 7 days old, is on regular WhatsApp, or the app is below 2.24.17."],
    ["\"Meta did not confirm access\"", "The person is not a tester/developer (D1), or the Tech Provider step (B5) is not finished."],
    ["Lead Ads login dialog errors or returns no Page permissions", "B9: set META_LEAD_CONFIG_ID on the production api to the Lead Ads Login for Business configuration. Unset keeps the classic scope dialog, which this app does not honour."],
    ["Lead Ads: Page connects but no lead arrives", "C5 missing (Page object leadgen not subscribed), the Page is not subscribed to the app (reconnect), or the Page connection was made by someone without lead access."],
    ["Messages stored but never appear / history missing", "Worker not running (check the worker log for queues registered), or wa.history.sync not requested within 24 h: reconnect the number."],
    ["Google connection breaks after about a week", "G3: the consent screen is still in Testing mode, where refresh tokens expire after 7 days. Publish it (and complete verification if Google asks)."],
    ["Google test data is refused (401)", "The key in the Google Ads form does not match the one the CRM shows. A reconnect issues a new key: paste it into every form again."],
    ["Reminder emails fail", "APP_URL is missing on the worker (the task.reminder job fails and alerts)."]
  ]
};
