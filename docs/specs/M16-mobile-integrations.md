# M16 · Integrations and connections in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [F14b](F14b-hub-ui.md), [L6](L6-meta-disconnect-and-connect-flow.md), [R4](R4-disconnect-all-connectors.md), [R7](R7-whatsapp-photos-and-number-delete.md) · Tracker: none

**Requested on 2026-12-27.** Status: S1 to S5 built on `app-changes`, not run on a device. **S2 is switched off** until M20 S0 passes on real phones. Report: [M16 to M20](../reviews/M16-M20-report.md).

## Goal

A person sees whether each lead source works, fixes a broken one from the phone, and connects a new one where a phone can do it.

**Who:** everyone for their own client project (`integration.manage`); a client user reads "Connectors". The Connections list of all client projects is staff only (`agency.read`).

**Decided by Vansh on 2026-12-28:**
- S2 may be built before the phone test of M20 S0, but **switched off**: one optional api setting, off by default. While it is off, the api refuses to start a sign-in from a phone and the app shows "Connect on the web". It is switched on only after S0 has passed on real phones. **Go-ahead (Vansh, 2026-12-28):** all developers have agreed; build it now on `app-changes`, switched off, without waiting for Alex.
- `expo-web-browser` is approved, for S2 only. No other new package.

## What a phone can do

| Connector | See status | Connect | Disconnect |
|---|---|---|---|
| Meta, Google, TikTok, LinkedIn, Snapchat | Yes | Yes (S2, S3) | Yes |
| Website form | Yes | Yes (S4); pasting the script needs a computer | No (not on the web either) |
| CSV import | Yes | Opens M18 S3 | No |
| WhatsApp | Yes | **On a computer** (S5) | Yes |

## S1 · See status and disconnect

| Route | Notes |
|---|---|
| `GET /m/v1/projects/:projectId/integrations` | `hubResponse` |
| `GET /m/v1/connections?attention=needs\|all` | Staff |
| `POST /m/v1/projects/:projectId/integrations/:platform/disconnect` | WhatsApp needs `numberId`; one audit row |
| `GET /m/v1/projects/:projectId/whatsapp/numbers` | `waNumbersResponse` |
| `GET /m/v1/projects/:projectId/whatsapp/numbers/:numberId/delete-counts` | Staff (`contact.delete`) |
| `DELETE /m/v1/projects/:projectId/whatsapp/numbers/:numberId` | Staff (`contact.delete`), one audit row |

**`/integrations`** (Menu, Setup)
- One card per connector, in the web's order (`ORDER` in `hub-grid.tsx`): mark, name, health, account, last lead, and the note in plain words from `integrations.note`.
- Health is always an icon and a word, never colour alone.
- When `connectEnabled` is false, show the reason from `reasonKey` ("Coming soon.") and no button.
- The card opens `/integrations/[platform]` with the actions: Connect, Reconnect or Change, and Disconnect.
- Disconnect opens a confirm sheet with the web's three parts: what is removed, what stays, what happens after. The words differ per platform (`integrations.disconnect.byPlatform`).

**WhatsApp numbers** (`/integrations/whatsapp`)
- Per number: label, number, health with its reason, and chat history ("Syncing {pct}%", "Done", "Reconnect needed").
- Disconnect for everyone. **Delete** for staff only: load the counts first, show them in the sheet, and keep the button disabled until they are there.

**`/connections`** (Menu, Agency)
- Chips **Needs attention** and **All connections**; filters for client project, connector and status.
- A row opens that client project's connector. This selects the project, so show its name on the screen.
- Empty: "Nothing needs attention".

**Push.** `connection_issue` opens `/integrations` of the push's `projectId`. Today it opens the Overview. The payload does not change.

**Done when**
- [ ] Every card shows the same status and note as the web.
- [ ] Disconnecting in the app shows on the web, and leads already received stay.
- [ ] A client user can disconnect a number but sees no Delete, and the api answers 403.
- [ ] A tapped `connection_issue` push opens the right client project.

## S2 · Sign in to a platform from the app

**The problem.** The platforms send the browser back to `{APP_URL}/api/oauth/{platform}/callback`. That page only accepts a browser holding the cookie that was set when the person pressed Connect on the web. The app has no such cookie, so today every sign-in started there would end as "sign-in expired". The addresses registered with the platforms must not change (CLAUDE.md).

**The flow**
1. The app calls `POST /m/v1/projects/:projectId/integrations/:platform/connect` and keeps the `state` from `oauthUrl` in memory only.
2. It opens `oauthUrl` in the system sign-in browser with `expo-web-browser` (`openAuthSessionAsync`). Never a WebView inside the app: Google refuses those, and the person could not see whose page it is.
3. The platform returns to the same web address as today.
4. The web callback sees that the state is marked as mobile and redirects to the verified address `https://tech.sharkx.ae/api/oauth/{platform}/app` with `code`, `state` and `error` only ([M20](M20-mobile-verified-links.md)).
5. The app checks that `state` is exactly the one it kept, then calls `POST /m/v1/oauth/:platform/complete`. On success it opens the choose step (S3).

**Api and web changes**
- The signed state (`connect/state.ts`) gets a channel. Four places sign and check it, and each needs the change and its own test: `meta/service.ts`, `google/service.ts`, `tiktok/service.ts` and `_shared/account-forms.ts` (LinkedIn, Snapchat). The phone's connect route signs `mobile`; a state without a channel means web, so sign-ins under way during a deploy still finish.
- The mobile complete route accepts only a mobile state, and the web one only a web state. Without this rule, a mobile state would be a way around the web's cookie check.
- The state still lasts 10 minutes and names the user and the client project. The api still compares the user with the signed-in person.
- The web has no secret, so it reads the channel without checking the signature, as `projectOfState` does today. It only decides where to redirect; the api does the real check.
- The web callback: a mobile state goes to the fixed app address above; everything else is unchanged. The target is never read from the request. TikTok's `auth_code` is passed on as `code`, as today.
- The answer keeps `no-store` and `no-referrer`. The code and state are never logged, on either side.
- `GET /m/v1/...` twins are not needed for the callback itself.

**The risk, and the answer.** Any app can claim `yancrm://` and receive the code.
- If our user started the sign-in, that app cannot use the code: finishing needs that same person's session.
- If an **attacker with a CRM login** started it and sent the platform's link to a Page owner, the state names the attacker. A bad app on the owner's phone could pass the code back, and the attacker could connect the owner's Page to their own client project. On the web the cookie stops this.
- So the code comes back through a verified link on `tech.sharkx.ae`, never through `yancrm://`. The full design is in [M20](M20-mobile-verified-links.md). S2 is not built until Alex has agreed to it; until then connecting stays on the web.

**What the person sees**
- Before the browser opens: which account to sign in with (`source.oauth.{platform}`) and one button, "Continue to {platform}".
- Closing the browser: "Sign-in was cancelled, so nothing was connected."
- Any failure: the reason in plain words (`integrations.reason`), with Try again.
- If the phone closed the app meanwhile, the kept state is gone: "The sign-in expired before it finished. Try again."

**Done when**
- [ ] Each platform connects on a real iPhone and a real Android phone, or is listed as not tested because access is pending.
- [ ] Tests: a mobile state on the web route and a web state on the mobile route are both refused; an expired, changed or another person's state is refused; nothing is stored in any of these cases.
- [ ] The web sign-in works exactly as before, with its existing tests unchanged.
- [ ] No code or state in the logs of web, api or app.

## S3 · Choose the account, the forms and the fields

| Route | Notes |
|---|---|
| `GET` and `PUT /m/v1/projects/:projectId/integrations/:platform/choices` | `stage` says whether this is the account or its forms; at most 50 ids |
| `GET /m/v1/projects/:projectId/integrations/:platform/forms` | Connected forms and the questions seen so far |
| `PUT /m/v1/lead-forms/:id/mapping` | Which question fills which field |
| `GET /m/v1/projects/:projectId/integrations/google/webhook` | Link and key for Google |

- One pushed screen per step, with "Step {n} of {total}". The steps come from the api's `steps`, as in the web's `wizard.tsx`.
- **Account:** a single choice. Meta: a saved Page is locked; "To use a different Page, disconnect this connection and connect again."
- **Forms:** several choices, search when there are more than ten, "Select all ({n})", "{n} of {total} selected".
- **Fields:** one form per screen. Each question is a row that opens a sheet of targets. "Skip for now" is allowed.
- **Google makes a new key at every sign-in, also on Reconnect, and the old key stops working at once.** Before a Google Reconnect, say: "You will get a new webhook key. New leads are refused until you paste it into each lead form in Google Ads." After it, always open the link and key step.
- **Google:** the 10-digit customer ID, then the link and the key. The key is a secret: show it only here, let the person select and copy it, never put it in the app's memory after the screen closes. Say that pasting it into Google Ads is easier on a computer.
- Leaving halfway keeps what is saved. The card says "Setup not finished" with **Continue** while the app stays open; after a restart, Change opens the same steps.
- The empty and error texts per platform come from `integrations.json` (`source` and its platform blocks).

**Done when**
- [ ] A connection started in the app can be finished on the web, and the other way round.
- [ ] After a Google Reconnect the person has seen the warning and the new key, and a test lead with the new key arrives.
- [ ] Two forms of one Page are chosen and mapped, and a test lead arrives with the right fields.

## S4 · Website form

| Route | Notes |
|---|---|
| `POST /m/v1/projects/:projectId/integrations/website/connect` | The connect route of S2; returns the script's key and the site addresses |
| `PUT /m/v1/projects/:projectId/forms/origins` | Site addresses that may send the form |
| `POST /m/v1/projects/:projectId/forms/rotate` | A new key; the old script stops working |

- Add, edit and remove site addresses. Each must start with `https://`.
- The script is shown as text that can be selected, with **Share script** (the system share sheet, no package), so it can be sent to whoever runs the site.
- "New form key" asks first, and says the script on the site must be replaced.

**Done when**
- [ ] The shared script is the same, character for character, as the web's, and a form using it delivers a lead.

## S5 · WhatsApp numbers are connected on a computer

Connecting uses Meta's own pop-up on our web page. It shows a QR code that the WhatsApp Business app has to scan, and that app is usually on the very phone the person is holding. So the app does not offer it.

- "Connect a WhatsApp number" and "Reconnect" open a sheet: "Open YAN CRM on a computer and scan the QR code with the WhatsApp Business app on this phone."
- **Send me the link** shares `{webUrl}/p/{projectId}/integrations` through the system share sheet. The link holds no sign-in.
- The number shows up in the app after pull to refresh, with its history progress.

**Done when**
- [ ] The link opens the right page after signing in on a computer, and the new number then appears in the app.

## Tests

- Api: parity and coverage for every route, S2's refusals, Delete refused for a client user.
- Unit: state comparison, step order per platform, notes and reasons for every code, `routeForPush` for `connection_issue`.
- By hand: cancel at each step, no network on return, a sign-in left open for more than 10 minutes.

## Questions for Vansh

1. **May we add `expo-web-browser`?** Answered 2026-12-28: yes, for S2 only. Recommended: yes. Without it S2 and S3 cannot be built, and connecting stays on the web.
2. **Should client users connect and disconnect from the phone?** Recommended: yes, as on the web. The confirm sheet protects against a wrong tap.

## Out of scope

New connectors, connecting WhatsApp by QR in the app, changing the platform apps or their registered addresses.
