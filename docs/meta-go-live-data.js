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
  "updated": "2026-11-30",
  "title": "Meta go-live: WhatsApp and Lead Ads",
  "intro": "One Meta app (SHARKX CRM) and one webhook callback serve both products. Code is on master and verified on fixtures only; nothing has run against real Meta yet.",
  "log": [
    ["2026-11-30", "B2 done: own phone added as recipient, test message sent."],
    ["2026-11-30", "B4 done: Require app secret is on."],
    ["2026-11-30", "B9: code ready, behind META_LEAD_CONFIG_ID (api only, production). Create the Lead Ads configuration, set the id, then run L1 and L2."],
    ["2026-11-30", "B9 code verified on master (25e61fc): env, loginUrl, metaStart, tests, docs. Open: Meta configuration, production variable, L1, L2."]
  ],
  "gates": [
    { "name": "1 · Business verification", "state": "In review, not Verified. Gates everything below.", "status": "waiting" },
    { "name": "2 · Tech Provider", "state": "Independent; needs Gate 1, then App Review.", "status": "blocked" },
    { "name": "3 · App Review", "state": "WhatsApp: 2 permissions. Lead Ads: 4 permissions.", "status": "blocked" },
    { "name": "4 · A real phone and a real Page", "state": "WhatsApp Business app number 7+ days old; a Page with a lead form.", "status": "waiting" }
  ],
  "parts": [
    {
      "key": "A",
      "title": "Part A · SHARKX confirms",
      "lead": "Send SHARKX the open rows of this part.",
      "items": [
        { "id": "A1", "status": "waiting", "who": "SHARKX admin", "where": "business.facebook.com/settings, Security Center", "what": "Verification is In review. Watch the submitter's email, answer document requests the same day, send a screenshot when it shows Verified." },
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
        { "id": "B3", "status": "todo", "who": "Dev", "where": "App settings, Basic", "what": "App domains (production web host), Privacy, Terms and User data deletion URLs (A4), a category. Copy App ID and App secret into the password manager.", "after": ["A4"], "note": "Can fill the domain and category now; the three URLs wait for A4." },
        { "id": "B4", "status": "done", "who": "Dev", "where": "App settings, Advanced", "what": "Require app secret is on. Our Graph calls send appsecret_proof, so both products keep working." },
        { "id": "B5", "status": "waiting", "who": "Dev + SHARKX", "where": "Customize, Become a Tech Provider", "what": "Independent Tech Provider. Step 1 verification (In review), step 2 App Review. SHARKX confirms the Terms accepted for SharkX L.L.C-FZ. Coexistence needs this status.", "after": ["A1"] },
        { "id": "B6", "status": "blocked", "who": "Dev", "where": "Facebook Login for Business, Settings", "what": "JavaScript SDK login on. Allowed Domains: production web host. Valid OAuth Redirect URIs: the production web origin and exactly https://<web>/api/oauth/meta/callback (needed by Lead Ads). HTTPS only.", "after": ["A5"] },
        { "id": "B7", "status": "blocked", "who": "Dev", "where": "Facebook Login for Business, Configurations, Create", "what": "Only the \"General\" variation is offered and cannot be changed later: do not create it. After Tech Provider onboarding or verification, create variation Embedded Signup, products Cloud API and WhatsApp Business app onboarding, permissions whatsapp_business_management and whatsapp_business_messaging. Copy the Configuration ID (META_ES_CONFIG_ID).", "after": ["B5"] },
        { "id": "B8", "status": "todo", "who": "Dev", "where": "Use cases, Add use case (Lead Ads)", "what": "Add the lead-ads use case on its own. Do not request permissions yet." },
        { "id": "B9", "status": "todo", "who": "Dev", "where": "Facebook Login for Business, Configurations, Create", "what": "Code is ready, behind META_LEAD_CONFIG_ID (api only). Create a second configuration: user access token, permissions pages_show_list, pages_manage_metadata, leads_retrieval, pages_read_engagement. Copy the configuration id. Unset keeps the classic scope dialog.", "note": "Code done and on master (25e61fc, typecheck re-checked). Still open in Meta: the configuration, then set the id. Set it on the production api only, then run L1 and L2. Plan: docs/specs/F5-B9-login-product-plan.md." }
      ]
    },
    {
      "key": "C",
      "title": "Part C · Production setup (Railway and the repo)",
      "lead": "Leave every META_* unset on staging: Meta allows one callback per app, so real platform checks run in production only.",
      "items": [
        { "id": "C1", "status": "todo", "who": "Dev", "where": "Your terminal", "what": "Generate TOKEN_ENC_KEY: node -e \"console.log('k1:'+require('node:crypto').randomBytes(32).toString('base64'))\". Generate META_WEBHOOK_VERIFY_TOKEN: openssl rand -base64 32. A different TOKEN_ENC_KEY on staging and production. Keys live only in Railway and the password manager." },
        { "id": "C2", "status": "todo", "who": "Dev", "where": "Railway, production, each service, Variables", "what": "Set the variable table below, then redeploy api, worker and web.", "after": ["C1", "B3"] },
        { "id": "C3", "status": "todo", "who": "Dev", "where": "GitHub", "what": "Open the release PR master to main and merge it (never push to main). Six migrations (0005 to 0010) run on the api's first boot. Before deploying, check production has no empty wa_numbers.phone_number_id, wa_numbers.waba_id, integration_tokens.account_ref (migration 0005 makes them NOT NULL). Check https://<api>/health and web /api/health.", "after": ["C2"] },
        { "id": "C4", "status": "blocked", "who": "Dev", "where": "Meta, WhatsApp, Configuration, Webhook", "what": "Callback https://<production api>/webhooks/meta, verify token = META_WEBHOOK_VERIFY_TOKEN, Verify and save (proves F3.2). Subscribe messages, account_update, history, smb_app_state_sync, smb_message_echoes.", "after": ["C3"] },
        { "id": "C5", "status": "blocked", "who": "Dev", "where": "Meta, Webhooks, object Page", "what": "Same callback URL and verify token, subscribe the field leadgen. (We also subscribe each client Page to the app when it connects.)", "after": ["C3"] }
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
        { "id": "L1", "status": "blocked", "who": "Dev", "where": "CRM, SHARKX test client, Integrations", "what": "Connect Meta Lead Ads as an app-role user: Facebook sign-in, choose the Page and the form, check the field mapping. Someone who is not Tester or Developer cannot connect until App Review passes.", "after": ["B9", "C5", "D1"] },
        { "id": "L2", "status": "blocked", "who": "Dev", "where": "developers.facebook.com, Tools, Lead Ads Testing Tool", "what": "Send a test lead. It must appear in the CRM within 30 seconds, flagged as a test lead. Confirm the dummy-value marker text and re-record api/tests/fixtures/meta/.", "after": ["L1"] },
        { "id": "L3", "status": "blocked", "who": "Dev", "where": "Same", "what": "Confirm a Page token still works after days (assumed not to expire). Try a deleted lead and a revoked token to learn the real Graph error codes. Update the fixtures.", "after": ["L2"] },
        { "id": "L4", "status": "blocked", "who": "Dev + pilot client", "where": "Pilot client", "what": "One real ad lead from a pilot client's Page, end to end.", "after": ["L3", "A6"] }
      ]
    },
    {
      "key": "E",
      "title": "Part E · App Review and going Live",
      "lead": "",
      "items": [
        { "id": "E1", "status": "blocked", "who": "Dev", "where": "Tech Provider page, App Review (WhatsApp)", "what": "Needs Verified. Meta asks for video that you can send messages and manage templates; our CRM is read-only and never sends, so this is an open question: read \"Record video documentation\" first. Likely a demo with Meta's own tools (test number, API Setup, a template in WhatsApp Manager) plus the connect flow from D3. Do not build sending into the CRM.", "after": ["A1", "A4", "D3"] },
        { "id": "E1b", "status": "blocked", "who": "Dev", "where": "App Review (Lead Ads)", "what": "Request leads_retrieval, pages_manage_metadata, pages_show_list, pages_read_engagement, one screen recording per permission: connect a Page in the CRM, choose a form, a lead arriving. Add business_management only if Review or a real connect asks for it.", "after": ["A1", "A4", "B9", "L2"] },
        { "id": "E2", "status": "blocked", "who": "Dev", "where": "Meta, top bar", "what": "When review passes and the A4 pages are live, switch the app from Development to Live.", "after": ["E1", "E1b"] },
        { "id": "E3", "status": "blocked", "who": "Dev", "where": "Railway, production", "what": "Only after Meta confirms access verification: delete META_ONBOARDING_LIMITED on the api (until then the card shows the limit notice, about 10 new connections a week).", "after": ["E2"] },
        { "id": "E4", "status": "blocked", "who": "Dev", "where": "Repo", "what": "After D5 and L2 to L4 pass, change release to 'live' for whatsapp and meta in api/src/modules/integrations/hub/registry.ts and ship it as a normal master to main release. Until then the cards keep \"Fixture-verified\".", "after": ["D5", "L4"] }
      ]
    }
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
    ["Reminder emails fail", "APP_URL is missing on the worker (the task.reminder job fails and alerts)."]
  ]
};
