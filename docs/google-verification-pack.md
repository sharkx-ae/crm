# Google OAuth verification pack (G3)

Drafts for the Verification centre. Edit the bracketed parts. Nothing here contains keys or ids.

## Fields

| Field | Value |
|---|---|
| App name | SHARKX CRM |
| App home page | https://tech.sharkx.ae |
| Privacy policy | https://tech.sharkx.ae/privacy |
| Terms of service | https://tech.sharkx.ae/terms |
| Authorized domain | sharkx.ae |
| Scopes | `openid`, `email` (non-sensitive); `https://www.googleapis.com/auth/datamanager` (sensitive) |

## Scope justification (paste into the form)

SHARKX CRM is a private portal used by SHARKX, a marketing agency in Dubai, and its clients. A client's authorised user connects their Google account so that the portal can send the client's own lead outcomes back to the client's own Google Ads account.

We request one sensitive scope, `https://www.googleapis.com/auth/datamanager`, and use it for a single purpose: to call the Data Manager API (`events:ingest`) and upload an offline conversion when a person at the client marks a lead as MQL or SQL. Each upload carries the click identifier (gclid) the lead arrived with, or hashed contact details (SHA-256 email and phone), the time, and the conversion action the client chose. Google Ads then learns which ads produced good leads.

We use `openid` and `email` only to show which Google account is connected.

What we do not do: we do not read, list or change campaigns, ads, budgets or any Ads data, and we do not use the access for anything other than uploading these conversions. The refresh token is stored encrypted (AES-256-GCM), is used only by our server, is never shown in the browser, and is deleted when the client disconnects Google. The portal only uploads for the Google Ads customer ID the client entered, and every upload is recorded in an audit trail. A narrower scope is not available: the Data Manager API requires this scope for event ingestion.

## Demo video (unlisted English YouTube, about 3 to 4 minutes)

Google asks for the full consent screen with the scope, and the feature that uses it. Record in one take, at 1080p, with a test client ("SHARKX test") and a test user listed on the consent screen.

1. Show https://tech.sharkx.ae in the browser address bar, the home page, then the privacy policy link.
2. Sign in as a test user. Open the test client, then **Integrations → Google**.
3. Click **Connect Google**. Pause on the **consent screen** so the app name, the Google account and the requested permission (Data Manager) are readable. Click **Allow**.
4. Back in the portal, show the connected state and that the portal shows only the account name.
5. Open the client's **Settings → Conversion feedback**. Show where the Google Ads customer ID and the conversion action are set.
6. Open a lead and mark it **MQL**. Show that the portal queues the conversion for Google, and the row in the conversion log.
7. Show **Disconnect**, and say that it deletes the stored token.

Narrate in plain English: what the app is, who uses it, what the scope is used for, and that it is used for nothing else.

## Before submitting

- [ ] Search Console shows `sharkx.ae` as verified (same Google account that owns the Cloud project).
- [ ] The home page, privacy and terms open without signing in, and the privacy policy mentions Google user data and the Limited Use rule.
- [ ] Branding saved with the same URLs as above.
- [ ] The video shows the same scope the consent screen lists.
- [ ] Be honest in the form about status: conversion feedback to Google is fixture-verified; the first real upload is G9, which needs a client's Google Ads account. If Google asks for a working demo, a test account with an UPLOAD_CLICKS action is needed.
