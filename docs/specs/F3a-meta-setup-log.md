# F3a · Meta setup log (WhatsApp go-live)

Dated record of what has been done on Meta, SHARKX and Railway for F3 (WhatsApp onboarding and webhook). The build steps are in [F3a-technical-plan.md](F3a-technical-plan.md) §9.5 and §10; the working checklist is the PDF "SHARKX-WhatsApp-Go-Live-Guide". **No secrets in this file:** the access token, app secret, phone number ID and WhatsApp account ID live in the password manager (and Railway for the app values), never in git.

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
6. Real QR connect with the pilot number (T10); record the App Review video; submit; go Live; remove `META_ONBOARDING_LIMITED`.
