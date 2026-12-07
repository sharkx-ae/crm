# L6 · Meta Lead Ads: clean Disconnect and a smoother connect flow
Owner: A (Alex) · full stack (web + api + tests) · Release: none (an **Extra**, asked for by the owner) · Tracker: id not allocated (see Dependencies) · PRD: not in the PRD

Written 2026-12-07 against `master` at `53a603b`. `docs/specs/F5-F6-technical-plan.md` lines 129 and 257 list "disconnect/delete a connection" as out of scope; this spec reverses that for Meta only, at the owner's request. Nothing else in F5/F6 changes.

## Goal
A person who manages a client can (S1) remove a client's Facebook Lead Ads connection cleanly, in one step, without losing a single lead, and reconnect at any time; and (S2) finish connecting without friction after coming back from Facebook, with Back and every failure explained in plain words.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Disconnect (Meta first, reusable by Google/TikTok) | none yet | 1 d |
| S2 | Connect flow after Facebook: auto-open, Back at every step, edge cases | none yet | 1.5 d |

## Shared by all sub-features
- **Tables touched:** `integrations`, `integration_tokens`, `lead_forms` (S1 deletes/updates), `audit_log` (S1 writes). No schema change, **no migration**. `leads`, `contacts`, `lead_events`, `webhook_events` are never touched.
- **Routes:** new `POST /projects/:projectId/integrations/:platform/disconnect`; existing `GET/PUT .../choices` gain small additive fields (S2).
- **Permissions:** `integration.manage` (matrix today: `ALL`, so a client user may disconnect their own client's connection, exactly as they may already connect it; staff can too). No new action. `can()` is re-checked in the api (`assertCan`) and in the Server Action.
- **Audit actions written:** new `integration.disconnected` (added to `api/src/contracts/audit.ts`; sentence added to `web/messages/en/audit.json` so the audit viewer can show it). Meta: `{ platform, pages, forms }` counts only.
- **Email templates:** none.
- **Files (api):** `contracts/hub.ts`, `contracts/audit.ts`, `contracts/functions.ts` (additive `saved`), `modules/integrations/_shared/adapter.ts` (optional `disconnect` slot), `modules/integrations/hub/{service,routes}.ts`, `modules/integrations/meta/{service,graph,index}.ts`, `modules/whatsapp/graph.ts` (one-line type widening, see S1 note), tests in `api/tests/http/lead-sources.test.ts` (+ a new `api/tests/http/meta-disconnect.test.ts`).
- **Files (web):** `components/integrations/{hub-grid,wizard,lead-source-steps}.tsx` (+ new `disconnect-dialog.tsx`), `lib/actions/hub.ts`, `app/api/oauth/[platform]/callback/route.ts`, `messages/en/{integrations,audit}.json`, the matching `*.test.tsx`, one Playwright spec.
- **Contracts:** two additive `contracts:` commits (disconnect shapes + audit action; choices `stage`/`saved`). Each followed by `node scripts/sync-contracts.mjs`. **I tell you before either is pushed.** `whatsapp/graph.ts` is not Meta's file: its one-line change also goes in its own commit and is flagged to its owner.

## Decisions I need you to confirm (defaults are what I will build)
| # | Question | Default |
|---|---|---|
| Q1 | Auto-open at step 2 after sign-in: only Meta, or every sign-in platform? | **Every sign-in platform** (Meta, Google, TikTok, LinkedIn, Snapchat). They share one `resume` code path; special-casing Meta would add code. The words and edge cases in this spec are Meta's; the others keep their existing reason strings. |
| Q2 | Esc today steps back one step and only closes at step 1. You asked that Esc mid-flow closes the dialog. | **Esc always closes** (Radix default). The Back button is the only way back. State survives because the card keeps "Setup not finished". This removes the `onEscapeKeyDown` back-step in `wizard.tsx` and its test. |
| Q3 | Back from "Choose forms" to "Choose Page": choosing a Page already subscribes the app and **deletes the other Pages' tokens** (`metaSaveChoices`), so the Page cannot be re-picked without a new sign-in. | **Back shows the Page step read-only**: the saved Page, pre-selected, text "To use a different Page, disconnect this connection and connect again", and a Continue button that **does not call the api** (no double submit). Alternative (keep all Pages' tokens until forms are saved) changes what "connected" means and is rejected here. |
| Q4 | Who sees Disconnect? | Everyone who can already open the hub (`integration.manage` is `ALL`). If you want clients blocked, that is a matrix change, not part of this spec. |
| Q5 | Tracker id. | None allocated (R2 precedent). I will not run `track.js` until you give an id. `docs/meta-go-live-data.js` has no row L6 (Part D2 stops at L4): I add one, status `todo` then `done`. |

## S1 · Disconnect
**Person story:** As someone who manages a client, I can disconnect that client's Facebook Lead Ads so the stored Page access is gone and Meta stops sending that Page's leads, while every lead already received stays, and I can connect again whenever I want.

**Screens (web):**
- Meta card on `/p/:projectId/integrations`: a **Disconnect** button, `secondary` (outlined, not red; the one red primary on the card stays Connect/Continue). Shown when the card status is not `not_connected` (Connected, Needs attention, Broken) **or** the "Setup not finished" marker is on (sign-in came back but the Page or forms are not finished; the api holds tokens although status is still `not_connected`). Hidden while the card is masked. (Shown even when `connectEnabled` is false: a connection whose credentials were removed from the environment must still be removable.)
- Button order on the card, end-aligned: Disconnect (secondary), then Change / Reconnect / Continue (existing). On 360px the two buttons wrap, never overlap.
- Confirm dialog (`Modal`, `title` "Disconnect Facebook Lead Ads?"), in plain words:
  - "This removes: the saved access to the client's Facebook Page, and the lead forms you chose."
  - "This stays: every lead and contact you already received. Nothing is deleted from the CRM."
  - "After this, new leads from that Page stop arriving here. You can connect again any time."
  - Buttons: **Cancel** (default focus) and **Disconnect** (`secondary`, not red). Focus returns to the card's Disconnect button on close; on success it returns to the card's Connect button (the Disconnect button is gone).
- While the request runs: Disconnect button `loading`, Cancel disabled, Esc/scrim do not close (no half state in the UI), double click sends once.
- Success: toast "Facebook Lead Ads disconnected. Your leads were kept.", dialog closes, `router.refresh()`, card reads **Not connected** with Connect; `writePending(projectId, 'meta', false)` clears the "Setup not finished" marker and `setPending(readPending(...))` updates the card at once.
- Failure: the standard error toast (`useIntegrationError`); the dialog stays open with Retry possible. Nothing in the UI claims success.
- RTL: dialog and buttons use logical properties only; no direction-specific icons. 360px: dialog is full-width minus the shell gutter, buttons stack.

**Server Action → api route:**
- Action `disconnectIntegration` in `web/src/lib/actions/hub.ts`: input `disconnectRequest`, `action: integration.manage`, output `disconnectResponse`.
- `POST /projects/:projectId/integrations/:platform/disconnect`, `access: 'session'`, `action: integration.manage` (project from params), body `{ projectId }` (must equal params, same as `connect`), `audit: 'one'`.
- Contracts (`api/src/contracts/hub.ts`, additive):
  ```ts
  export const disconnectRequest = z.object({ projectId: z.uuid(), platform: hubPlatform });
  export const disconnectResponse = z.object({
    ok: z.literal(true),
    pages: z.number().int().min(0), // Page tokens removed
    forms: z.number().int().min(0), // lead forms removed
  });
  ```
  and `'integration.disconnected'` in `api/src/contracts/audit.ts`.
- Hub service `disconnect(session, projectId, platform, cfg)` in `hub/service.ts`: `assertCan`, look up the adapter, call the optional `adapter.disconnect(session, projectId, cfg)` slot (new, in `_shared/adapter.ts`). An adapter without the slot gives `VALIDATION { reason: 'no_disconnect' }`. **Only Meta gets the slot now**; Google and TikTok add theirs later without touching the route, the contract or the dialog (the dialog's words come from `source.<platform>` keys; only `meta` exists now).

**Rules (Meta `metaDisconnect` in `meta/service.ts`):**
1. One `withSystem(projectId)` transaction:
   1. Find the integration row. None found: write the audit row (no `entityId`, counts 0) and return ok.
   2. Read this integration's token account refs (the Page ids) and count its `lead_forms`. Remember whether a Page was **chosen** (`status !== 'not_connected'`): only then was a Page subscribed. ~~For each chosen Page also look up whether another integration still holds a token for the same Page id~~ **Dropped when building:** `integration_tokens` has no cross-client read policy (only `lead_forms` has one), so the check would need a migration. Every chosen Page is unsubscribed; see Risks in the as-built section.
   3. Delete the integration's `lead_forms` and `integration_tokens`.
   4. Update the integration row: `status 'not_connected'`, `mode 'awaiting'`, `accountLabel null`, `note null`, `updatedAt now`. (`lastDataAt` is kept: the card still says when the last lead came.)
   5. `audit(tx, { action: 'integration.disconnected', entity: 'integration', entityId, meta: { platform: 'meta', pages, forms } })`, exactly one row, always (including the no-op), because the route declares `audit: 'one'`.
   6. `emitChange(tx, 'health', projectId, integrationId)`.
2. **After the transaction commits**, best effort and never failing the disconnect: for each Page to unsubscribe, Graph `DELETE /{pageId}/subscribed_apps` with the Page token read **before** the delete (kept in memory only, never logged). Any `GraphError`, timeout or a Page token that no longer opens is swallowed with `log.warn({ route: 'meta.disconnect', reason: 'unsubscribe_failed' })`: no token, no Page id, no response body in the log. A Page we cannot unsubscribe keeps pinging our webhook; those deliveries are skipped as `unrouted` (no form), so nothing breaks.
3. `DELETE` needs the shared Graph helper `call()` in `modules/whatsapp/graph.ts` to accept `'DELETE'` (its `method` type is `'GET' | 'POST'`). One-line additive change, own commit, tell the file's owner.
4. **Idempotent:** a second call on an already `not_connected` row returns ok with `pages: 0, forms: 0` (and still leftover tokens, if any, are removed). A partly finished setup (status `not_connected`, tokens present, no Page chosen) removes the tokens, calls no Graph, and counts `pages` from the tokens removed.
5. **Leads and contacts are never touched.** A lead already ingested keeps `source: meta` and its `formId` text (no foreign key to `lead_forms`).
6. **Form freed for another client:** deleting the `lead_forms` rows releases `lead_forms_external_form_id_unique`, so another client can now connect that form. A re-delivery for a disconnected form is `unrouted` and skipped.
7. A concurrent second disconnect or a callback racing it: the transaction takes the integration row lock (`SELECT … FOR UPDATE` on the row) so two disconnects serialise; the second sees an empty state and is the no-op above.
8. No token, Page name, PII or message body reaches a log, an audit row, an alert or an error text.

**Errors (AppError codes) and what the person sees:**
| Situation | Code | Person sees |
|---|---|---|
| Not allowed on this client | `FORBIDDEN` / `NOT_FOUND` (existing wrapper) | the standard "you cannot do this" toast |
| Platform has no disconnect yet | `VALIDATION { reason: 'no_disconnect' }` | generic error toast (the button is not rendered for those platforms, so this is defence only) |
| Database failure | unexpected | generic error toast, `error_log`, nothing half-done (one transaction) |
| Graph unsubscribe fails | none (best effort) | nothing; success toast. Logged as a warning without secrets |

**Done when (S1):**
- [ ] Meta card shows an outlined **Disconnect** when Connected / Needs attention / Broken / Setup not finished; hidden otherwise.
- [ ] The confirm dialog says what is removed, what stays, and that the client can reconnect.
- [ ] One transaction removes the integration's `lead_forms` and `integration_tokens`, resets the row to `not_connected` / `awaiting` / no label / no note, writes one `integration.disconnected` audit row and emits the health change.
- [ ] After commit, each chosen Page not used by another connection is unsubscribed from our app; a Graph failure never fails the call and never logs a secret.
- [ ] A second call returns ok; a client user is refused for another client's project and, if the matrix ever denies `integration.manage`, the api refuses and the button is hidden.
- [ ] The same form can be connected by another client right after.
- [ ] Leads and contacts are unchanged (row counts and content).
- [ ] The card flips to Not connected after the toast; the "Setup not finished" marker is cleared.
- [ ] Contracts synced; `integration.disconnected` has a sentence in the audit viewer.

**Tests:**
- *api integration* (`meta-disconnect.test.ts`, real Postgres, Graph stubbed with `setGraphFetch`): full disconnect removes forms and tokens, resets the row, writes exactly one audit row with counts and no token; the subscribed_apps `DELETE` goes to the right Page after commit; Graph 500, a timeout and a token that cannot open do not fail it; second call is ok and writes one row; unfinished setup (tokens, no Page) is cleaned with no Graph call; a Page shared with another client's connection is not unsubscribed; another client can `addLeadForms` the freed form id; seeded leads and contacts are byte-for-byte unchanged; a client user of another project gets 404; an anonymous call gets 401; no tenant query outside `withSystem`/`withTenant` (existing guard test).
- *api unit:* route registers with `audit: 'one'` (the test-mode assert already enforces exactly one row).
- *web unit* (`hub-grid.test.tsx`, `disconnect-dialog.test.tsx`): button shown/hidden per state; button is not red; dialog text; Cancel keeps everything; confirm calls the action once on a double click; success clears the localStorage marker, toasts and refreshes; failure keeps the dialog open; focus returns to the opener.
- *e2e (one path, stubbed api):* connected Meta card → Disconnect → confirm → card says Not connected → Connect is available.

## S2 · Connect flow after Facebook
**Person story:** As someone connecting a client, when I come back from Facebook the Page choice is already open, I can step back at any point without losing what I saved, and when something goes wrong the dialog says what happened and what to do next.

**Screens (web):**
- **Auto-open.** `hub-grid.tsx`: when the page arrives with `resume` (`?connected=<platform>`), after `writePending(true)` and cleaning the address, it opens the wizard at step 2 (the same `carryOn` path: `initialSteps: LEAD_SOURCE_STEPS`, `initialIndex: 1`), with the card's button as the focus-return opener (looked up by `data-platform`; the opener ref is set before open). The toast "Signed in" stays. Remove the doc comment "Nothing opens by itself" and update the test that asserts it (`hub-grid.test.tsx`, "coming back from sign-in opens nothing").
- **Continue is kept** for: a person who closed the dialog, a reload, or coming back within the 24 h marker (`PENDING_TTL_MS`). It opens at step 2 as today. A reload after auto-open does not re-open the dialog (the address was cleaned); the card shows Setup not finished + Continue + Disconnect.
- **Stale or dead Continue.** If the dialog opened by Continue finds no usable sign-in (the choices call returns no Pages and the status is `not_connected`, or `saveChoices` answers `signin_expired`), step 2 shows the plain note "Your Facebook sign-in has expired" with a primary **Sign in with Facebook** button that starts a fresh `startConnect` (same code as the Connect button, so the 10-minute signed state and cookie are new) and moves to step 1. Going Back to step 1 of a resumed dialog also gets a live **Sign in with Facebook** (it asks for a fresh URL when none is held) instead of the disabled button with "close and select Connect again".
- **Back at every step** (button only; Esc closes, Q2):
  | From | Back goes to | Guarantees |
  |---|---|---|
  | Check fields | Choose forms | The forms saved so far come back **pre-checked** (api `saved`, below); "Save and continue" is enabled with them; saving them again adds nothing (the api skips ids this connection already has), so no duplicates and no extra audit churn beyond one `choices_saved` per save. |
  | Choose forms | Choose Page (read-only, Q3) | The saved Page is selected; its Continue moves forward **without calling the api**. |
  | Choose Page | Sign in | A live Sign in button; nothing saved is touched until the person actually signs in again (a reconnect refreshes only the chosen Page and keeps every mapping). |
  Every Save/Continue button is disabled while its request runs, so Back then Save cannot send twice, and a response arriving after the person went Back is ignored (the step id is checked before applying it).
- **Stage from the api, not from the forms count.** Today `AccountThenForms` decides "Page stage vs forms stage" from whether any forms exist. A connected Page with zero forms is therefore shown as the Page picker, and saving it sends the Page id as a form id (`unknown_form`). The api now answers the stage; the UI uses it.
- **Closing mid-flow** (Esc, scrim, X, reload, tab closed): nothing is rolled back and nothing half-saved is hidden. After a Page was saved the card says Connected with the Page name, plus Setup not finished (marker) with Continue and Disconnect both available. Before a Page was saved it says Not connected + Setup not finished with Continue and Disconnect. Focus returns to the card button that opened it (Connect, Continue or the auto-open opener).
- 360px and RTL: the stage indicator, the Back row (`justify-start`, arrow flips with `rtl:`), and the new notes wrap; no horizontal scroll at 360px; logical properties only.

**Server Actions → api routes:**
- Additive contract changes (own `contracts:` commit):
  - `choice` gets `saved: z.boolean().optional()` (true for the Page and the forms already stored for this connection).
  - `listChoicesResponse` gets `stage: z.enum(['account', 'forms']).optional()` (Meta: `forms` once a Page is chosen, otherwise `account`). Older callers ignore both.
- `metaChoices` fills `stage` from the integration status and `saved` from `lead_forms` / the chosen Page.
- New reasons carried by `INTEGRATION_ERROR { details.reason }` (no new error code): `signin_expired`, `page_access_lost` (below).

**Rules and edge cases** (each has a test and words in `integrations.json`; the ones that arrive as an action error are added to `REASONS` in `wizard.tsx`; the ones that arrive as `?error=` are read by `t.has('reason.<x>')` in `hub-grid.tsx`):
| Case | What happens | Plain words (en) |
|---|---|---|
| Facebook cancelled or denied | Callback sends `?error=denied`; no dialog; toast. Card unchanged (Connect or, if one was in progress, Continue + Disconnect). Existing key, wording refined. | "You cancelled the Facebook sign-in, so nothing was connected. Select Connect to try again." |
| Facebook returns no Pages | `no_pages` (exists). Callback stores nothing. | "That Facebook account does not manage any Page. Sign in again with the account that manages the client's Page." (kept) |
| Sign-in link expired or pending record stale | New `signin_expired`: `saveChoices` with no stored tokens / no such Page (today a generic NOT_FOUND), and the callback route when the cookie is missing or differs from the state (today `/clients?error=denied`, "cancelled", which is wrong). Dialog shows a **Sign in with Facebook** button instead of a dead end. | "Your Facebook sign-in has expired. Sign in again to carry on." |
| Form already belongs to another client | `form_taken` (exists). Wording says who can fix it, never which client. Back to the forms step, nothing saved for that save. | "That form is already connected to another client. Ask whoever manages it to disconnect it there, or contact SharkX support." |
| Page access lost | `metaChoices`/`metaSaveChoices` map a Graph `rejected` answer with code 190 (token invalid) to new `page_access_lost`; code 200/10 stays `page_role_missing`; everything else stays `graph_unavailable`. A token already marked `broken` (`note: page_access`) keeps the card note. | "Facebook no longer lets SharkX use this Page. Sign in again to give access back." (+ catalog `note.page_access` for the card: "Facebook no longer accepts this connection. Select Reconnect to sign in again.") |
| Graph unavailable | `graph_unavailable` (exists); Retry button in the step. Nothing changed. | "Facebook is not responding right now. Nothing was changed. Try again in a minute." (kept) |
| Double click on Connect / Continue / Save | `begin` guards with a ref (not only state, which updates a render later) so two clicks in one tick send one `startConnect`; buttons are `loading`/disabled while a request runs. | none |
| Reload in the middle of a step | Address is clean, marker is in localStorage: card shows Setup not finished + Continue (+ Disconnect). Continue reopens at step 2 and loads the stage from the api. | "Setup not finished" (exists) |
| Two browser tabs | The second Connect overwrites the OAuth cookie, so the first tab's return fails the cookie check: `signin_expired` (not "cancelled"). If both finish, the last save wins and each save is idempotent (re-saving the same Page or forms changes nothing). Other tab's card catches up on the next refresh/visit; nothing is pushed live (out of scope). | "Your Facebook sign-in has expired…" |
| Esc / scrim / X mid-flow | Closes; state consistent as described under Closing mid-flow. | none |

**Rules:** no new dependency; no tenant data cached; `saved` and `stage` come from the same `withSystem(projectId)` read as today (no new query path); no token or Page id in any new log line.

**Done when (S2):**
- [ ] Returning from Facebook opens the wizard at step 2 (Choose Page) on its own, once; reload does not reopen it; Continue still works for a later return (24 h) and after a reload.
- [ ] The "Nothing opens by itself" comment is gone and its test is replaced by the auto-open test.
- [ ] Back (button) works at Check fields → Choose forms → Choose Page → Sign in; saved forms come back pre-checked; the read-only Page step never calls the api; no double submit.
- [ ] A connected Page with zero forms shows "no forms yet" with Check again, not the Page picker.
- [ ] Every edge case in the table has its message in `integrations.json` and a test.
- [ ] A stale Continue offers a fresh Sign in, never a dead dialog; the "close and select Connect again" dead end no longer appears for sign-in platforms.
- [ ] Esc closes at every step; the card then says Setup not finished with Continue and Disconnect.
- [ ] RTL and 360px checked; focus returns to the opener on close (including after auto-open).

**Tests:**
- *web unit:* auto-open at step 2 with focus returning to the Meta card button; reload does not reopen; Continue after 24 h marker; stale-Continue offers Sign in and starts a fresh connect; Back chain (fields → forms → Page read-only → sign in) with the `saveChoices` mock asserted **not called** by Back and called once on a double click of Save; saved forms pre-checked; zero-forms stage; each reason string renders; double click on Connect calls `startConnect` once; Esc closes (and no longer steps back); closing leaves marker + Continue + Disconnect.
- *web route test:* callback with missing or mismatched cookie redirects with `signin_expired`.
- *api integration:* `metaChoices` returns `stage` and `saved` for each state (no Page, Page + 0 forms, Page + saved forms); `saveChoices` with no tokens → `signin_expired`; Graph 190 → `page_access_lost`, 200 → `page_role_missing`, 500 → `graph_unavailable`; saving the same forms twice is one set of rows; `form_taken` reveals no client name.
- *e2e (stubbed api):* sign-in return opens the Page step; choose Page → forms → fields → Done; Back at each step; Esc mid-flow then Continue.

## Dependencies
- F5 (Meta connect, choices, leadgen) merged: yes. F14b hub/wizard merged: yes. No other spec blocks this.
- Contracts change twice (additive), a one-line widening of `whatsapp/graph.ts`: tell the owner of each before push.
- Tracker id and the go-live row (Q5) need your answer before I touch either. I never edit `tracker/` by hand.

## Out of scope
- Disconnect for Google, TikTok, LinkedIn, Snapchat, WhatsApp (the slot exists; only Meta is wired). A WhatsApp or website/CSV disconnect.
- Deleting leads, contacts or a client; re-pointing old leads at a form.
- Changing the chosen Page without disconnecting first (Q3), a multi-Page connection, live sync between two open tabs.
- Changing who may manage integrations (`can()` matrix), Meta App Review work, flipping `release` to `live`.
- Any change to what WhatsApp or the conversion feedback loop sends.

## Build order (one sub-feature at a time, small commits, `L6:` prefix)
1. `contracts:` disconnect shapes + `integration.disconnected` (tell you, then `sync-contracts`).
2. `L6: S1` api (graph DELETE widening in its own commit, adapter slot, `metaDisconnect`, route, tests), then web (dialog, action, card, catalog, audit sentence, tests). `node scripts/verify.mjs`.
3. `contracts:` choices `stage` / `saved` (tell you).
4. `L6: S2` api reasons + `metaChoices` fields + tests, then web (auto-open, Back, stale sign-in, reasons, Esc, callback cookie reason, tests). `node scripts/verify.mjs`.
5. Docs: this spec ticked, `F5-F6-technical-plan.md` out-of-scope lines pointing here, `docs/meta-go-live-data.js` row L6.
Nothing is pushed without your word; commits stay local on `master`.

## As built (2026-12-07)
Q1–Q5 were answered with the defaults. Commits: `contracts:` (disconnect shapes + audit action) and one for choices `stage`/`saved`; `L6:` Graph DELETE widening, S1 api, S1 web, S2 api, S2 web (see `git log --grep L6`).

**Differences from the text above**
- No "Page shared with another client" check (RLS, see S1 rules). Risk: two clients that both connected the **same** Page would lose each other's leads if either disconnects. A Page normally belongs to one client. If two do share one, "Sign in again" on the other client does **not** re-subscribe it (only choosing the Page does): that client must Disconnect and connect again. When testing with one Page on two test clients, disconnect the first before connecting the second.
- Saved forms come back ticked **and locked** ("Already connected"): the step only adds forms, it never removes one, so an untick would have been a lie.
- No "Signed in" toast on auto-open: a toast stacked above the dialog took the first Esc press.
- The OAuth callback now deletes the cookie only for a matching return (it used to delete it first, which let a stale tab break the newer tab's sign-in), and a mismatch lands on the client's own page with `signin_expired` (the project id is read from the unsigned state only to choose the page; that page still checks access).
- `reason.denied` and `reason.form_taken` got new wording; `source.signedIn` was removed (unused).

**Not done**
- The Playwright e2e path (stubbed api) was not written: it needs `pnpm build` and the fake api; the component and api tests cover each step.
- 360px and RTL were checked by code (logical properties only, `pnpm lint` logical-css clean, wrapping flex rows) and not on a device. English-only mode (R2) is on, so RTL is not rendered today.

**Tests:** api `tests/http/meta-disconnect.test.ts` (14), `tests/http/meta-connect-flow.test.ts` (12), the disconnect route added to `tests/http/r1-route-isolation.test.ts` (another client and an unknown project); web `disconnect.test.tsx` (11), new cases in `hub-grid.test.tsx`, `lead-source-steps.test.tsx`, `wizard-refresh.test.tsx` and the callback `route.test.ts`.
