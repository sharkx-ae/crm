# R4 · Disconnect a connected account on every connector

Owner: A (Alex) for the hub, the shared route and WhatsApp; B (John) for Google, TikTok and LinkedIn · full stack (web + api + tests) · Release: none (an **Extra**, asked for by the owner on 2026-12-13) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

Rewritten 2026-12-13 from the 2026-12-11 draft. The product decision is locked below. Meta (L6) and Snapchat (F9b) already disconnect. This spec adds the same confirmed step for every other signed-in account. CSV wording and the sidebar scrollbar from the draft are already in the tree: do not touch them.

## Goal

Whoever manages a client can disconnect any signed-in account from that client in one confirmed step. New leads or messages from that account stop arriving. Every lead, contact and WhatsApp chat already in the CRM stays. They can connect the same account again later.

## Locked decisions

| # | Decision |
|---|---|
| D1 | Disconnect is on every signed-in connector once it holds a connection: Google, TikTok, LinkedIn, and each WhatsApp number. Meta and Snapchat already have it and stay as they are. |
| D2 | The button shows when the card is Connected, Needs attention or Broken, and when setup was started and left unfinished. It stays available when Connect itself is disabled. It is hidden when nothing is connected. |
| D3 | Website form and CSV import get no Disconnect. They are not signed-in accounts. |
| D4 | WhatsApp Disconnect marks that one number `not_connected` and keeps every chat and message. The `wa_numbers` row is not deleted, because deleting it cascades to `wa_conversations` and `wa_messages`. |
| D5 | A WABA token and its `subscribed_apps` subscription are removed only when the last connected number of that WABA is disconnected. |
| D6 | Ending the link inside the WhatsApp Business app is told to the person in the dialog. No extra Meta offboarding call is added unless a documented call is found while building S4 and written back here before it is used. |
| D7 | One existing route. No new route, no migration, no new dependency. |

## Sub-features

| # | Sub-feature | Owner | Est. |
|---|---|---|---|
| S1 | Google Disconnect | B | 0.5 d |
| S2 | TikTok Disconnect | B | 0.5 d |
| S3 | LinkedIn Disconnect | B | 0.5 d |
| S4 | WhatsApp Disconnect, one number at a time | A | 1.5 d |
| S5 | Hub buttons, dialog words, audit sentence | A | 0.5 d |

Build S1–S3 in any order after the contract commit. S4 needs the contract. S5 needs S1–S4 so a button is never offered for an adapter that cannot do it.

## Shared by all sub-features

- **Never changed by a disconnect:** `leads`, `contacts`, `lead_events`, `webhook_events`, `wa_conversations`, `wa_messages`. A lead keeps its `source` and its form id as text.
- **Route (already exists):** `POST /projects/:projectId/integrations/:platform/disconnect` (`access: 'session'`, `action: integration.manage`, `audit: 'one'`). Body `projectId` must equal the path. No second route.
- **Contract (one additive `contracts:` commit, then `node scripts/sync-contracts.mjs`):** in `api/src/contracts/hub.ts`, `disconnectRequest` gains optional `numberId: z.uuid().optional()`. `disconnectResponse` gains optional `numbers: z.number().int().min(0).optional()`. `pages` and `forms` stay. In `api/src/contracts/whatsapp.ts`, `waHealthReason` gains `disconnected_by_user`. Tell the other dev before this commit is pushed. Do not hand-edit `web/src/contracts`. Add the same additive lines to `docs/specs/CONTRACTS.md` §6 (the disconnect route, `numberId`, `numbers`, the new health reason).
- **Who may do it:** `integration.manage`, the same people who can connect. `can()` is checked again in the api and in the Server Action. No matrix change.
- **Audit:** the existing `integration.disconnected` action. Meta stays `{ platform, pages, forms }` counts only. WhatsApp adds `numberId` (the CRM uuid) and `numbers`. No token, phone number, account id, Page id, form id or message text.
- **Adapter slot:** optional `disconnect()` on `LeadAdapter` in `api/src/modules/integrations/_shared/adapter.ts`. Google, TikTok and LinkedIn fill it. The hub route does not grow a platform `if` for those three. WhatsApp is the one branch in `hub/service.ts` `disconnect`, because it needs `numberId` and is not a lead-form adapter.
- **Pattern for S1–S3 (copy `api/src/modules/integrations/snapchat/disconnect.ts`):**
  1. Read what is stored, in one `withSystem(projectId)` read, outside the write transaction.
  2. Network **outside** any transaction. Two kinds of call, and they are not the same: a call that must succeed before we forget the secret (Snapchat style: failure throws `INTEGRATION_ERROR`, nothing local is deleted, the person sees the usual integration error and can retry); a revoke that is best effort (failure is `log.warn` with a route and a reason only, and the disconnect still finishes).
  3. One transaction: lock the integration row (`SELECT … FOR UPDATE`), delete this integration's `lead_forms` and `integration_tokens`, set `status` `not_connected`, `accountLabel` null, `note` null. Keep `lastDataAt`. One `integration.disconnected` audit row. `emitChange(tx, 'health', projectId, integrationId)`.
  4. Idempotent. A second call finds nothing, still writes its one audit row, returns ok with zero counts.
- **A platform call is written only after its current documentation is read.** Record the URL, the method and the date in this spec under that sub-feature before the call is added. If the docs disagree with a rule here, stop and say so. Do not invent an endpoint.
- **Logs, alerts, errors:** no token, no PII, no message body, no account id.
- **UI:** English only (`messages/en`). Logical properties only. The Disconnect control is `secondary` (outlined). The card keeps its one Spectrum primary button. At 360px the two card buttons wrap and do not overlap. Focus returns to the Disconnect button on cancel, and to the card's main button after success (the Disconnect button is gone). While the request runs, Confirm shows loading, Cancel is disabled, Esc and the scrim do not close, and a double click sends once.
- **Files:** listed under each sub-feature. Do not edit Meta's `metaDisconnect` or Snapchat's `snapchatDisconnect` except if a shared helper they already use must grow an argument, and then only in that helper's own commit.

## S1 · Google Disconnect

**Person story:** As someone who manages a client, I can disconnect its Google lead-form connection so Google can no longer use our access, while every lead already received stays.

**What is stored today:** refresh token at `integration_tokens.account_ref = 'oauth'` (`OAUTH_REF` in `google/service.ts`), webhook key at `account_ref = 'webhook-key'` (`KEY_REF`), plus this integration's `lead_forms` rows.

**Platform call (confirmed 2026-12-13):** `POST https://oauth2.googleapis.com/revoke` with form field `token` (the refresh token). Google's OpenID Connect reference, Revocation Endpoint (page updated 2026-03-27), describes this URL and method. An empty HTTP 200 is success. A failure is a warning; the disconnect still finishes. This matches the rule below.

**Rules (`api/src/modules/integrations/google/disconnect.ts`, wired from `google/index.ts`):**

1. Read the refresh token and the webhook-key row. None found: the no-op in the shared pattern.
2. Best effort, outside the transaction: revoke the refresh token at the URL confirmed above. A failure is a warning, not an error. The disconnect still finishes.
3. Transaction as in the shared pattern. Deleting the `webhook-key` row is what makes a later post fail: `acceptGoogleWebhook` finds no key and refuses it. We cannot delete the webhook URL a person pasted into Google Ads.
4. Connect again already issues a new key. The dialog says the old Google Ads webhook must be replaced with that new key.

**Dialog words** (`disconnect.byPlatform.google` in `messages/en/integrations.json`):

- Removes: the saved Google sign-in and the webhook key.
- Stays: every lead and contact already received.
- After: new Google leads stop being accepted here. In Google Ads, remove the webhook from the lead form. Until you do, Google may still try to send leads, and they will be refused. Connect again for a new webhook key.

**Done when:** Disconnect shows on a Connected, Needs attention, Broken and Setup-not-finished Google card. One transaction, one audit row, counts only. A post with the old key is refused. Seeded leads are unchanged. A second call returns ok. Reconnect issues a new key.

**Tests:** `api/src/modules/integrations/google/disconnect.test.ts` (real Postgres, Google revoke stubbed). Web coverage is in S5.

## S2 · TikTok Disconnect

**Person story:** As someone who manages a client, I can disconnect its TikTok lead-form connection so new leads from that advertiser stop being accepted here.

**What is stored today:** OAuth secret at `account_ref = 'oauth'` (`OAUTH_REF` in `tiktok/service.ts`), chosen forms, and a lead subscription created by `subscribeLeads` in `tiktok/api.ts` (`PATHS.subscribe`).

**Platform calls (confirmed 2026-12-13):**

Unsubscribe exists. `POST https://business-api.tiktok.com/open_api/v1.3/subscription/unsubscribe/` with JSON `app_id`, `secret`, `subscription_id` (Cancel a subscription, v1.3). `subscription_id` is not stored: `subscribeLeads` discards the create response. It is read with `GET https://business-api.tiktok.com/open_api/v1.3/subscription/get/` (`app_id`, `secret`, `subscribe_entity=LEAD`, `page`, `page_size`; the official example is `curl --get`). Get subscription details of a developer app, v1.3. The list is filtered to our callback (`{apiUrl}/webhooks/tiktok`) and this advertiser. A failure of get or unsubscribe throws `INTEGRATION_ERROR` reason `tiktok_unavailable` (the existing `integrations.reason.tiktok_unavailable` sentence) and leaves the secret and the forms. No matching subscription: disconnect continues. No advertiser yet (subscribe was never called): skip unsubscribe. App credentials missing while an advertiser is stored: throw, because the webhook cannot be confirmed gone.

Token revoke exists and is best effort, after unsubscribe has succeeded. `POST https://business-api.tiktok.com/open_api/v1.3/oauth2/revoke_token/` with JSON `app_id`, `secret`, `access_token` and header `Access-Token` (Revoke a long-term access token, v1.3). A failure is a warning and the disconnect still finishes. Revoke does not run when unsubscribe failed.

**Dialog** (unsubscribe exists, so the subscription does not remain):

- Removes: the saved TikTok sign-in and the lead subscription for this advertiser.
- Stays: every lead and contact already received.
- After: new TikTok leads stop being accepted here. The lead subscription for this advertiser is cancelled. You can connect again any time.

**Rules (`tiktok/disconnect.ts`, wired from `tiktok/index.ts`):**

1. Read the secret, the advertiser and the forms. None found: the no-op.
2. The calls recorded above. Unsubscribe is outside the transaction, before the local delete. A failure throws `INTEGRATION_ERROR` and leaves the secret and the forms. Token revoke is best effort and runs only after unsubscribe succeeded.
3. Transaction as in the shared pattern. Clearing the row also clears the `webhook_off` note.

**Done when:** Disconnect on every non-empty TikTok state. A later delivery for that advertiser is stored raw and closed as unrouted, and is not replayed after reconnect. Leads unchanged. The unsubscribe failure mode matches whichever branch step 2 recorded.

**Tests:** `tiktok/disconnect.test.ts`. Stub the platform. Cover the recorded branch (throw-and-keep, or best-effort with the dialog sentence).

## S3 · LinkedIn Disconnect

**Person story:** As someone who manages a client, I can disconnect its LinkedIn lead-form connection so the poll stops and the saved access is gone.

**What is stored today:** OAuth secret and the poll cursor (`integration_tokens.account_ref = 'poll_cursor'`, `CURSOR_REF` in `_shared/poll.ts`), chosen forms, and the card note (`linkedin_access` or `linkedin_version`). LinkedIn is polled. There is no webhook to remove.

**Platform call (confirmed 2026-12-13):** no such call. Microsoft Learn's Authorization Code Flow (3-legged OAuth; the page lists authorize, exchange, authenticated requests and refresh, and no revoke), Programmatic Refresh Tokens, Token Introspection (updated 2025-02-05) and Error Handling do not document `POST https://www.linkedin.com/oauth/v2/revoke`. A member removes access in LinkedIn settings; introspection can then report `status: revoked`. That is not a revoke call, and disconnect does not call LinkedIn. Deleting the stored secret is what stops the poll.

**Dialog:**

- Removes: the saved LinkedIn sign-in.
- Stays: every lead and contact already received.
- After: polling stops, so new LinkedIn leads are not read here. Connect again starts a fresh window.

**Rules (`linkedin/disconnect.ts`, wired from `linkedin/index.ts`):**

1. Read the secret. None found: the no-op.
2. No revoke call, as recorded above.
3. Transaction as in the shared pattern. Deleting `integration_tokens` removes the secret and the `poll_cursor`. Reset clears `note`. The existing `lead.poll` job already skips `status = 'not_connected'`; add a test that it does for this client after disconnect. Reconnect starts with no cursor, so the next poll uses a fresh window.

**Done when:** Disconnect on every non-empty LinkedIn state. The poll does not run for that client. Leads unchanged. Reconnect does not resume the old cursor.

**Tests:** `linkedin/disconnect.test.ts`, plus the poll-skips assertion.

## S4 · WhatsApp Disconnect, one number at a time

**Person story:** As someone who manages a client, I can disconnect one WhatsApp number. Its chats stay. New messages for it are not recorded. The client's other numbers keep working.

**Platform calls (confirmed 2026-12-13):** `DELETE https://graph.facebook.com/<API_VERSION>/<WABA_ID>/subscribed_apps` is documented (Managing webhooks, "Unsubscribe from a WABA", updated 2026-06-30). The token identifies the app. Success is `{ "success": true }`. It runs best-effort after the commit, and only when this call removed that WABA's token. A failure is `log.warn({ route: 'whatsapp.disconnect', reason: 'unsubscribe_failed' })` with no token and no id.

`POST https://graph.facebook.com/<API_VERSION>/<PHONE_NUMBER_ID>/deregister` is documented (Register a business phone number; Graph API v27.0) and those pages say it cannot deregister a number that is in use with both Cloud API and the WhatsApp Business app. This CRM connects coexistence numbers only, so deregister is not called. The dialog's After line is the offboarding path those pages describe: WhatsApp Business, Settings, Account, Business Platform.

**Screens:** each row in `web/src/components/integrations/wa-number-list.tsx` gets a **Disconnect** button for a number whose `health` is not `not_connected`. Outlined, small, not the red primary. The card itself has no Disconnect button. The confirm dialog names the number's label and the last four digits of `phoneE164` only:

- Removes: new messages from this number arriving here, and the history sync.
- Stays: every chat and message already in the CRM. Nothing is deleted.
- After: to also end the link on the phone, open WhatsApp Business, Settings, Account, Business Platform.

Buttons: **Cancel** (default focus) and **Disconnect**. Success toast uses the existing `disconnect.done` shape with the platform name. The row then shows health **Not connected** and reason **Disconnected from the CRM**, and the existing **Reconnect** button. Reconnect uses the current QR connect flow. Do not build a second reconnect.

**Server:** `disconnectWhatsAppNumber` in `api/src/modules/whatsapp/service.ts`, called from `hub/service.ts` `disconnect` when `platform` is `whatsapp`.

1. `numberId` is required for WhatsApp and forbidden for every other platform. Missing on WhatsApp, or present on Google, TikTok, LinkedIn, Meta, Snapchat, Website or CSV: `VALIDATION`. Another project's number id: `NOT_FOUND` (404). A number already `not_connected`: ok, no further change, still one audit row.
2. `assertCan('integration.manage')`.
3. One transaction, integration row locked. Set that number `health` `not_connected`, `healthReason` `disconnected_by_user`, `healthAt` now, `syncState` `none`. Clear `syncContactsAt`, `syncHistoryAt`, `syncAttemptAt`, `syncLastChunkAt` so the history watchdog does not restart a sync. Do not delete the number, its conversations or its messages.
4. If no number of that `wabaId` is still `health <> 'not_connected'`: delete that WABA's `integration_tokens` row and, when no connected number remains on the client, set the WhatsApp integration `not_connected` with `accountLabel` null and `note` null. If another number on the same WABA is still connected, leave the token and leave the integration status as the worst of the remaining numbers (the rule the hub already uses).
5. After commit, and only when step 4 removed the token: best-effort `DELETE /{wabaId}/subscribed_apps` with the token read before the delete. `graph.ts` already allows `DELETE`. Failure is `log.warn({ route: 'whatsapp.disconnect', reason: 'unsubscribe_failed' })` with no token and no id. A missing documented offboarding call is not added (D6).
6. A message that still arrives for a number with `healthReason` `disconnected_by_user` is stored raw and closed as `unrouted`. It is not written to `wa_messages`. Read the F3b echo and history notes before changing that path. If the change would drop an echo or a history chunk for a number that is still connected, stop and report it. Do not widen the skip to other health reasons.
7. Reconnecting the same number uses the existing upsert on `phone_number_id` / `phone_e164` and continues the same conversations.
8. One audit row, `meta: { platform: 'whatsapp', numberId, numbers }` with `numbers` 0 or 1. `forms` 0, `pages` 0.

**Catalog:** `integrations.whatsapp.healthReason.disconnected_by_user` = "Disconnected from the CRM". The chip is the existing neutral `not_connected` tone, not a warning.

**Done when:** Disconnect on each connected, needs-attention and broken number; hidden when already not connected. Chats still open. A new inbound message for that number is not in the inbox and the raw event is closed unrouted. Another number on the same WABA still receives. The last number of a WABA removes its token and calls unsubscribe once. Reconnect restores the same chats. A second disconnect of the same number is ok.

**Tests:** api integration in `api/tests/http/` (stub Graph). Assert no `wa_conversations` or `wa_messages` row is removed. Web: the row button, the dialog's last-four-digits line, Cancel, and the Disconnected chip.

## S5 · Hub wiring

**Screens:** `web/src/components/integrations/hub-grid.tsx`.

- `DISCONNECTABLE` becomes `meta`, `snapchat`, `google`, `tiktok`, `linkedin`. WhatsApp is not in that list.
- Keep the current show rule: the platform is in that list, the card is not masked, and either `status` is not `not_connected` or the unfinished-setup marker is on.
- `disconnect-dialog.tsx` reads `disconnect.byPlatform.<platform>.removes|stays|after` when those keys exist, and otherwise the shared `disconnect.removes|stays|after` (Meta and Snapchat keep the words they have).
- Google, TikTok and LinkedIn get the words in S1–S3. TikTok's After line matches the branch recorded in S2.
- The Server Action `disconnectIntegration` forwards `numberId` only for the WhatsApp dialog.
- Success still clears the unfinished-setup marker for that platform and calls `router.refresh()`.
- An adapter with no `disconnect` slot still answers `VALIDATION` `{ reason: 'no_disconnect' }`. The button is not shown for those cards. Website and CSV never show it.

**Audit viewer:** `integration.disconnected` already has a sentence in `messages/en/audit.json`. Extend it only if the viewer would hide a WhatsApp row for lack of `pages`/`forms`. The sentence stays free of phone numbers and account ids.

**Done when:** a connected Google, TikTok and LinkedIn card shows Disconnect; a not-connected one does not; Website and CSV never do; Meta and Snapchat still do; WhatsApp shows it on the number row only. Confirming Google, TikTok or LinkedIn calls the api once with that platform and no `numberId`. Confirming a WhatsApp number calls it with `platform: 'whatsapp'` and that `numberId`.

**Tests:** update `web/src/components/integrations/disconnect.test.tsx`. It currently expects a connected Google card to have no Disconnect button. That expectation flips for Google, TikTok and LinkedIn when connected, and stays absent for CSV and for a not-connected card. `hub-grid.test.tsx` stays green, including the single red button on a card.

## Errors the person sees

| Case | API | What the person sees |
|---|---|---|
| Not signed in | 401 | The usual signed-out error |
| Not allowed | 403 | The usual forbidden toast |
| WhatsApp number from another client, or unknown id | 404 | The usual not-found toast. The dialog stays open |
| `numberId` on the wrong platform, or missing on WhatsApp | 422 `VALIDATION` | The usual validation toast. The dialog stays open |
| TikTok unsubscribe refused, when S2 recorded that branch | 502 `INTEGRATION_ERROR` | Nothing was changed. Retry is possible |
| Google or LinkedIn revoke failed | still 200 | Disconnect completes. A warning is logged, with no token |
| Database failure | 500 | Generic toast. The transaction rolled back |

## Tests (the set that must exist when this is done)

- Api, real Postgres, platform HTTP stubbed, per connector: forms and tokens gone, row reset, exactly one audit row, no secret in it, second call ok, other client's id 404, anonymous 401, seeded leads and contacts unchanged.
- Google: a post signed with the old key is refused.
- LinkedIn: `lead.poll` does not ingest for that client.
- TikTok: the S2 branch that was recorded.
- WhatsApp: chats remain; last number of a WABA deletes the token and unsubscribes once; a sibling number leaves the token; a delivery for `disconnected_by_user` is stored and closed unrouted; reconnect keeps the conversation ids.
- Web: button shown and hidden per the table in S5; Disconnect is not the red primary; dialog words per platform; Cancel sends nothing; double click sends once; success toasts and refreshes; failure leaves the dialog open.
- No new Playwright spec. Component and api tests cover it, as they did for L6.

## Dependencies

L6 (generic slot, route, dialog), F9b Snapchat disconnect (the pattern to copy), F3b (WhatsApp health, sync markers, ingest), F9a TikTok subscribe, F6 Google key, F9b LinkedIn poll. All already in the tree.

## Out of scope

- Deleting leads, contacts, chats, a client or a user.
- A hard delete of a WhatsApp number, or any typed "erase history" confirmation.
- Disconnect for the Website form or CSV import. Website already rotates its key. CSV stays **Import leads**.
- Changing the Meta Page or the Snapchat form without a disconnect.
- Changing who may manage integrations.
- Any change to conversion feedback, or to what a still-connected WhatsApp number sends and receives.
- Rebuilding Meta or Snapchat disconnect.
- A tracker id, a go-live row, or a push to `master`.

## Build order

Each step is its own commit. Message prefix `R4:` except the contract commit, which is `contracts:`. Do not push unless the owner asks. Before each push that is asked for: `git pull --rebase`, then `node scripts/verify.mjs` for the apps that commit touched.

1. Read the platform docs named in S1, S2 and S3. Write the confirmed URL or the "no such call" answer into this file. That edit can ride in the same commit as the adapter it describes.
2. `contracts:` additive shapes, `CONTRACTS.md`, `node scripts/sync-contracts.mjs`. Tell the other dev before pushing.
3. `R4: disconnect Google` (S1).
4. `R4: disconnect TikTok` (S2).
5. `R4: disconnect LinkedIn` (S3).
6. `R4: disconnect a WhatsApp number` (S4).
7. `R4: show Disconnect on every connected account` (S5), then `node scripts/verify.mjs --all`.
