# F16d · Google Ads and YouTube lead forms go-live (OAuth verification, real forms, conversion upload)
Owner: Alex for the platform steps (SHARKX/client Google Ads admins needed); the Google module is John's, so code changes go through him · Days 17–30 · Release none · Status: **partly done; domain, branding and redirect are done (2026-12-09); app name fixed, demo video recorded and verification submitted (2026-12-11), now in Google's review; real forms and upload wait on a client account** · Tracker: F16.4 · Related: F6, F11b, [google-verification-pack](../google-verification-pack.md)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
A client connects Google, leads from Search and YouTube lead forms arrive (Demand Gen only if Google supports lead forms there, see G8), status changes upload as conversions through the Data Manager API, and the Google card is Live without the 7-day token expiry.

## Done
- Code F6.1 to F6.3 (OAuth, key-verified lead-form webhook, mapping, health) and F11.3 (Data Manager sender, 85%): fixture-verified.
- G1 production Google Cloud project, Data Manager API enabled; 2026-12-09: Branding filled on `tech.sharkx.ae` and Google-verified, `sharkx.ae` verified in Search Console, `datamanager` scope and justification saved.
- G2 web OAuth client created; 2026-12-09: `https://tech.sharkx.ae/api/oauth/google/callback` added and the consent screen opens for the CRM. (Check `APP_URL` on the api and remove the Railway URI after it is tested.)
- Verification pack drafted (`docs/google-verification-pack.md`); public home, privacy and terms pages live on `tech.sharkx.ae` (2026-12-06).
- Decision: Data Manager only (no developer token needed for leads or conversions). The claim that the Google Ads API no longer accepts new offline-conversion adopters is unsourced here: cite Google's docs in `docs/google-verification-pack.md` or drop it.

## Not done
| Step | What | Depends on |
|---|---|---|
| G2 | `APP_URL` on the api confirmed as the final domain (2026-12-11). Still open: test one connect on `tech.sharkx.ae`, then remove the Railway redirect URI | Alex |
| G3 | **State 2026-12-11:** app name fixed (G3a), demo video recorded, verification submitted; Audience is In production and External. Verification centre: Homepage and Branding passed (10 Dec), Privacy policy under review, App functionality, Appropriate data access and Minimum scopes pending; Google quotes 4 to 6 weeks with a first email in 3 to 5 days. Google's Third Party Data Safety Team also replied that the app looked internal or personal and needs no verification; that is wrong (clients are outside our domain), so do NOT choose Make Internal. Answer on the newest Google email or resubmit from Data access if the button returns, using the "Resubmission" section of the verification pack (new wording, demo with an outside test user). Original step: fix the app name, record the demo video, submit, publish and check Audience. Verification takes 3 to 5 business days or longer. In Testing mode refresh tokens expire after 7 days. Interim option: publish without verification, which stops token expiry but shows an unverified-app warning and caps the app at 100 users | Demo video, Google |
| G4 | Per client: a Google Ads admin, the 10-digit customer ID, a live lead-form asset. Check each client's vertical (clinics, aesthetics, real estate) against Google's lead-form policy first: sensitive verticals are not eligible, so do not promise Google leads before this check | Client |
| G5 | Confirm no developer token is needed (the customer ID is typed by hand; listing accounts would need one) | Alex |
| G6 | Connect with a test user while the screen is in Testing; type the customer ID | G4 |
| G7 | Paste the webhook URL and key into the form; Send test data arrives with dummy values flagged `is_test` | G6 |
| G8 | One real lead per form type: Search, YouTube video. Demand Gen: Google's help says lead forms are not supported there and the Ads side is unclear, so confirm it; if unsupported, remove Demand Gen from the wizard text | G7, client |
| G9 | Real conversion upload: customer ID plus an `UPLOAD_CLICKS` conversion action; first real upload. Leads without a `gclid` are skipped, so test with a lead that has one | Client account |
| G10 | After G7 to G9, set `release: 'live'` for google | G9 |
| Screen | No UI yet for the Ads customer ID in the conversion setup | Alex |

## Acceptance criteria
- [ ] Consent screen published and verified (or the interim "publish without verification" choice recorded with its limits).
- [x] Branding, domain and redirect URI on the final domain (2026-12-09). [ ] `APP_URL` confirmed and the Railway URI removed.
- [ ] A real lead for each supported form type (Search, YouTube; Demand Gen if supported) arrives and maps; test data flagged.
- [ ] A real conversion upload accepted by Google; failure shows its retry state.
- [ ] Release flag flipped.

## Dependencies
F6, F11b (code), F16a (domain, public pages). Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Edge cases
- Verification asked for a demo: use a test Google Ads account with an `UPLOAD_CLICKS` action; be honest that conversion feedback is fixture-verified until G9.
- Client refuses admin role: nobody can paste the key into the form; the card explains it.

## Out of scope
Ads management, Google Analytics, Google Business Profile, Keyword Planner.
