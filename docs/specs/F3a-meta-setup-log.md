# F3a / F5 · Meta setup log (WhatsApp and Lead Ads go-live)

Dated record of what has been done on Meta, SHARKX and Railway for F3 (WhatsApp onboarding, webhook, history sync) and F5 (Meta Lead Ads). Lead Ads is the second half of this file ("Meta Lead Ads (F5)"); both products share one Meta app, one webhook callback and the same Railway variables. The build steps are in [F3a-technical-plan.md](F3a-technical-plan.md) §9.5 and §10; the working checklist is [F3-F5-meta-go-live-guide.md](F3-F5-meta-go-live-guide.md) (revision 2 of the PDF "SHARKX-WhatsApp-Go-Live-Guide", now with Lead Ads and the F3b real checks). **No secrets in this file:** the access token, app secret, phone number ID and WhatsApp account ID live in the password manager (and Railway for the app values), never in git.

## Status on 28 Nov 2026

| Area | State |
|---|---|
| F3a code (connect, webhook, token sealing, review fixes) | Done and pushed (`d12b8fe`, `c915413` on origin/master, 27 Nov). F3.2 at 80 %, F3.1 at 90 % in the tracker |
| SHARKX business verification (SharkX L.L.C-FZ) | **Submitted, "In review"** at Meta (about 2 business days from submission). Not Verified yet. SHARKX said "done"; the status shows otherwise |
| Meta app "SHARKX CRM" | Created 28 Nov under the SharkX L.L.C-FZ portfolio. Use case: *Connect with customers through WhatsApp*. Contact email: admin@conalytic.com. Dev mode (Unpublished) |
| Permissions | `whatsapp_business_management` and `whatsapp_business_messaging` added, status "Ready for testing" |
| Facebook Login for Business | Present in the app menu |
| Tech Provider | Onboarding started as **Independent Tech Provider** (28 Nov). Meta shows two steps: 1 Business verification (In review), 2 App Review (review settings, video, submit). The Tech Provider Terms were accepted by the Conalytic developer; SHARKX has **not yet confirmed** it approves |
| Meta test WhatsApp account | Test number claimed (Meta's sandbox number). Phone number ID, WhatsApp account ID and temporary token saved by Alex in the password manager |
| Embedded Signup configuration | **Blocked.** The login-variation list offers only "General", which cannot be changed later, so none was created. Check again after Tech Provider onboarding or verification completes |
| F3b code (history sync, live messages, linking, health alerts) | **Built and pushed, fixture-verified only** (29 Nov, `7f683c4`). Nothing in it has run against real Meta yet: tracker F3.3, F3.4, F3.8 at 90 % "real connect pending". The hub label stays "Fixture-verified" |
| Railway production variables, F3a release, webhook callback | Not done |
| Real QR connect, App Review, going Live | Not started (need Verified and Tech Provider) |

## Not confirmed yet (check and tick)
- [ ] Require app secret turned on (App settings → Advanced).
- [ ] App ID noted; App secret stored in the password manager.
- [ ] Domain verified in Business Settings → Brand Safety → Domains (guide A3).
- [ ] Recipient phone number added in Step 1 "Try it out" and the test message received.
- [ ] Staging: the api and worker boot (they need `TOKEN_ENC_KEY`, required since F3a; staging auto-deploys from master).

## Waiting on SHARKX
- [ ] Meta business verification finished (Security Center shows Verified); they watch the submitter's email for document requests.
- [ ] Privacy policy, terms of service and data-deletion instructions: live URLs.
- [ ] Production web address (and api address) for the SDK domains and the webhook callback.
- [ ] Confirmation that SHARKX approves the Tech Provider Terms accepted for SharkX L.L.C-FZ.
- [ ] Facebook accounts of the testers (including the pilot client's owner).
- [ ] Pilot client with a WhatsApp Business app number: app 2.24.17 or later, in use for 7 days or more, supported country, owner available with the phone for the QR and the 6-month history (within 24 h of connecting).

## Open questions
1. **App Review evidence.** Meta's Tech Provider page asks for video proof that "you can send messages and manage templates". The CRM is read-only and never sends (SOW out of scope, CLAUDE.md). Open question: does Meta accept a demo with its own tools (test number, template in WhatsApp Manager) for a read-only product? Read the "Record video documentation" screen and decide before recording. Do not build sending into the CRM.
2. **Embedded Signup variation.** What unlocks "WhatsApp Embedded Signup" in the configuration list (Tech Provider, verification, or something else)?
3. **Meta-hosted embedded signup.** The Tech Provider page offers a hosted onboarding link. It would change how the code reaches us (our flow uses the JS SDK pop-up). Not adopted; revisit only if the pop-up flow is blocked.
4. **Webhook before verification.** Whether Meta lets an unverified business register the webhook callback (guide step C4) is unverified.

## Log
| Date | Event |
|---|---|
| 20 Nov | "SHARKX Admin Requirements" sent to SHARKX (22 items) |
| 27 Nov | F3a committed (`d12b8fe`), independently reviewed, fixes committed and pushed (`c915413`) |
| 28 Nov | SHARKX reports business verification done; Security Center shows "In review" for SharkX L.L.C-FZ |
| 28 Nov | Meta app "SHARKX CRM" created (WhatsApp use case, SharkX L.L.C-FZ); both WhatsApp permissions added |
| 28 Nov | Embedded Signup configuration tried: only the "General" variation is offered; not created |
| 28 Nov | Independent Tech Provider onboarding started; two steps shown (verification in review, App Review) |
| 28 Nov | Meta test number claimed; IDs and token stored in the password manager |

## Next steps, in order
1. Today: Require app secret; note App ID; add own number as recipient and send the test message; read "Review your app settings" and "Record video documentation" on the Tech Provider page.
2. Check Railway staging boots; set `TOKEN_ENC_KEY` on api and worker for staging and production.
3. Set the api and worker Meta variables on production (not the web ones until the configuration ID exists, because web needs `META_APP_ID` and `META_ES_CONFIG_ID` together). Release `master` → `main`.
4. Register the webhook callback, press "Verify and save", subscribe the five fields, send a test message (proves F3.2).
5. When SHARKX shows Verified: Tech Provider step 2, create the Embedded Signup configuration, set `META_ES_CONFIG_ID`, SDK domains, add testers.
6. Real QR connect with the pilot number (T14 in the F3b plan); record the App Review video; submit; go Live; remove `META_ONBOARDING_LIMITED`.
7. **F3b real check, right after the first real connect:** history arrives within 24 h of connecting, a new customer message and an owner reply (echo) are both stored once, the chat is linked to the right lead, then disconnect the number in WhatsApp and confirm Needs attention plus one alert email. Re-record the `recorded-*` fixtures, update the F3b assumptions ledger (§0), then mark F3.3, F3.4 and F3.8 done.

---

# Meta Lead Ads (F5)

The Facebook and Instagram lead-form connector. **Code: done and on master (28 Nov), fixture-verified only.** Everything below that touches Meta is not started or not confirmed. Technical detail: [F5-F6-technical-plan.md](F5-F6-technical-plan.md) (§12 lists what could not be confirmed, §13 what was built). Variable and Railway steps: [ENVIRONMENTS.md](../ENVIRONMENTS.md), "Release checklist: F5 and F6".

## Status

| Area | State |
|---|---|
| F5 code (OAuth connect, Page and form choice, mapping, `leadgen` processing, hub card) | Done on master. Tested on hand-built fixtures; hub card carries the **Test mode** ribbon (was the "Fixture-verified" chip until 2 Dec) |
| Same Meta app as WhatsApp ("SHARKX CRM") | Yes: one app, one callback `<api>/webhooks/meta`. Lead Ads adds the **Page** webhook object and the field `leadgen` |
| Facebook Login product | The app menu shows **Facebook Login for Business**. Risk 1: code ready, behind `META_LEAD_CONFIG_ID` |
| Lead Ads permissions | Not added, not requested. Needed: `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` |
| App Review for those permissions | Not started (needs Verified business) |
| Railway variables, OAuth redirect URI, webhook subscription | Not done |
| Real lead through the Lead Ads Testing Tool | Not done |
| `integration.health` job calling `metaHealth` | Not built (F14a, release 3): expiry and "Broken" alerts will not fire by themselves |

## Risks to settle first
1. **Login product mismatch.** Outcome: **code ready, behind `META_LEAD_CONFIG_ID`.** The app shows Facebook Login for Business. The connect link stays the classic `scope` dialog until the production api sets `META_LEAD_CONFIG_ID` (a second Login for Business configuration: user access token and the four Page permissions). That id is public, api only, and not part of the all-or-none Meta group. Do not set it on staging. The dialog itself is not proven until L1.
2. **Business verification** gates App Review for all four permissions (same dependency as WhatsApp).
3. **One callback per Meta app.** Lead Ads and WhatsApp share it, so staging cannot have its own Meta callback: all real platform checks run on production (decision from F3a).
4. **Page tokens.** We assume a Page token obtained from a long-lived user token does not expire. Confirm on the first real connect; if it does, health and reconnect (F14a) matter earlier.

## Not confirmed yet (check and tick)
- [ ] Risk 1 dialog proven in dev mode (code ready, behind `META_LEAD_CONFIG_ID`). Create the Lead Ads configuration, set the id on the production api, then run L1.
- [ ] Exact scope list Meta requires today (plan §12).
- [ ] The marker text the Lead Ads Testing Tool puts in dummy leads, so test leads are flagged (plan §12). Re-record `api/tests/fixtures/meta/`.
- [ ] Graph error codes for a deleted lead and a revoked token (plan §12).
- [ ] Facebook Login → Valid OAuth Redirect URIs contains `<APP_URL>/api/oauth/meta/callback`.
- [ ] Webhooks → object **Page** → callback `<API_PUBLIC_URL>/webhooks/meta` and the same verify token, field `leadgen` subscribed.
- [ ] A test user with a role on the app (Tester or Developer) who is admin of a test Page with a lead form.

## Waiting on SHARKX
- [ ] Meta business verification (shared with WhatsApp).
- [ ] The Facebook Page of each client, with a person who has full control of the Page and lead access in the client's Business settings, available to connect it.
- [ ] A live lead form per client (and, for review, a way to submit a test lead), plus one real ad or the Testing Tool.
- [ ] Privacy policy, terms and data-deletion URLs (also required by App Review; shared with WhatsApp).
- [ ] Confirmation that SHARKX approves requesting these permissions on its behalf.
- [ ] Production web and api addresses (also for the callback and the OAuth redirect).

## Todo, in order
1. **Risk 1:** code ready, behind `META_LEAD_CONFIG_ID`. Create the Lead Ads configuration in Meta, set the id on the production api only, then run L1 and L2. Owner: Alex.
2. Railway **production**, api and worker: `API_PUBLIC_URL` (api only), and the Meta variables already planned for WhatsApp (`META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION`, api also `META_WEBHOOK_VERIFY_TOKEN`). Redeploy api, worker and web; check `/api/health` and the api logs.
3. Meta app: add the OAuth redirect URI; Webhooks → Page → callback + verify token → subscribe `leadgen`.
4. In dev mode, connect a test Page through the hub wizard (Connect → choose Page and form → check the field mapping). Send a lead with the **Lead Ads Testing Tool**: it must appear in the CRM within 30 s and be flagged as a test lead. Fix the ⚑ items and re-record the fixtures.
5. **App Review**: request the four permissions with a screen recording per permission (connect a Page, choose a form, a lead arriving). Needs Verified business, privacy and data-deletion URLs.
6. **Go Live**: switch the app to Live; change `release` to `'live'` for `meta` in `api/src/modules/integrations/hub/registry.ts` and ship that as a normal `master` → `main` release.
7. Pilot client: connect their Page, one real lead end to end.

## Open questions
1. Does App Review accept a read-only product (we only receive leads, never post or manage ads)? Describe each permission by what the screen recording shows.
2. Is `business_management` needed for Page access via Business Manager assets? Request it only if Review or a real connect asks for it.

## Log (Lead Ads)
| Date | Event |
|---|---|
| 28 Nov | F5 phase 1 built on fixtures and pushed to master |
| 29 Nov | F5 review fixes (OAuth bound to the browser and the user); release checklist added to ENVIRONMENTS.md |
| 30 Nov | Risk 1: code ready, behind `META_LEAD_CONFIG_ID` |
