# M20 · Verified links: come back to the app safely after a platform sign-in

Owner: M (mobile), with Alex for the web callback and the state · Branch: `app-changes` · Parents: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules), [M16](M16-mobile-integrations.md) S2 (the sign-in this protects) · Tracker: none

**Requested by Vansh on 2026-12-27.** Status: S1 to S4 built and reviewed on `app-changes`, **switched off**. S0 needs real phones and is still to do. Report: [M16 to M20](../reviews/M16-M20-report.md).

**Decided by Vansh on 2026-12-28:** S1 to S4 may be built before the phone test of S0, but switched off (one optional api setting, off by default; the app then shows "Connect on the web"). The setting is switched on only after S0 has passed on real phones. `expo-web-browser` is approved for this and nothing else. **Go-ahead (Vansh, 2026-12-28):** all developers have agreed; build it now on `app-changes`, switched off, without waiting for Alex.

## Goal

After someone signs in to Meta, Google, TikTok, LinkedIn or Snapchat from the app, the one-time code goes back to **our** app and to no other app on the phone.

## The problem

A custom address such as `yancrm://` can be claimed by any app. The damage case is in M16: an attacker with a CRM login sends their own sign-in link to a Page owner, a harmful app on the owner's phone catches the code, and the owner's Page ends up connected to the attacker's client project.

A **verified link** is a normal `https://` address on our own domain. The phone checks a file on that domain which names our app, and then gives the link to our app only. Another app cannot be named there without access to our website.

## Decisions

| # | Decision |
|---|---|
| D1 | The domain is **`tech.sharkx.ae`** (Vansh, 2026-12-27: the final domain, where the web is live). The api stays on `api.tech.sharkx.ae` |
| D2 | The addresses registered with the platforms do not change: `https://tech.sharkx.ae/api/oauth/{platform}/callback` |
| D3 | The app claims only a **second** address, `https://tech.sharkx.ae/api/oauth/{platform}/app`, for the five platforms. It never claims the callback or any other page, or people who use the web on a phone would be thrown into the app |
| D4 | A code or a state is **never** sent to `yancrm://`. If the verified link does not work, the person finishes on the web |
| D5 | If a phone cannot do this safely, the app does not offer Connect there. It shows "Connect on the web" (S4) |

## The flow

1. The app starts the sign-in and keeps the `state` in memory (M16 S2, steps 1 and 2).
2. The platform sends the browser to the usual callback.
3. The callback sees a mobile state and redirects to `/api/oauth/{platform}/app` with `code`, `state` and `error` only.
4. The phone gives that address to our app. The app checks that the `state` is the one it kept, then calls `POST /m/v1/oauth/:platform/complete`.
5. If our app is not there to take it, the browser shows the fallback page of S2. Nothing is connected.

## S0 · Prove it on real phones first (half a day, before anything else)

Build a small test version: the two files of S1, the address of D3 and one button. Use a made-up code, not a real platform.

- [ ] iPhone: the sign-in window hands the `https` address back to the app. Expo offers this as `preferUniversalLinks: true` on **iOS 17.4 and later**.
- [ ] Android: Chrome gives the address to the app after a redirect that comes from **another** website. Test Samsung Internet as the default browser too.
- [ ] Without our app installed, the same link stays in the browser.
- [ ] With a second test app that claims the same address, the link still goes to ours.

**Not confirmed from documentation, so S0 has to answer it:**
- Which entry Apple needs in the domain file for this return: `applinks`, `webcredentials` or both. Start with both.
- Whether Expo notices an `https` return on Android. Its page only describes `yancrm://` style returns. If it does not, the app listens for the link itself and closes the browser.
- What `preferUniversalLinks` does below iOS 17.4.

If S0 fails on one system, that system keeps "Connect on the web" and the other still ships.

## S1 · Prove to the phones that the domain is ours

**Two public files on the web app**

| Address | For | Says |
|---|---|---|
| `/.well-known/assetlinks.json` | Android | Package `ae.sharkx.yancrm` and the SHA-256 fingerprints of its signing keys |
| `/.well-known/apple-app-site-association` (no extension) | iPhone | `{TeamID}.ae.sharkx.yancrm` with exactly the five paths of D3 |

- Serve both as route handlers in `web/`, over https, as `application/json`, with no redirect and no sign-in. `proxy.ts` already skips addresses with a dot; a test must prove it stays so.
- The values come from `web/src/lib/env.ts`: `MOBILE_IOS_TEAM_ID` and `MOBILE_ANDROID_CERT_SHA256` (one or more, separated by commas). They are public, not secrets. With a value missing or malformed, that file answers 404.
- **Android fingerprints:** list the key Google Play signs with (Play Console, App signing) and the key of the test builds (`eas credentials -p android`). With only the upload key, store installs fail although test builds work.

**The app**
- `app.json`: iOS `associatedDomains` for `tech.sharkx.ae`; Android `intentFilters` with `autoVerify: true` and the five exact paths of D3. No wildcard host and no other path.
- Set `EXPO_PUBLIC_WEB_URL` to `https://tech.sharkx.ae` and `EXPO_PUBLIC_API_URL` to `https://api.tech.sharkx.ae` for the production build. Today `eas.json` has a placeholder for the api and no web address.
- This changes the native app, so it needs a new store build. An update over the air is not enough.

**Done when**
- [ ] Both files open in a browser on the live domain, with status 200, the right type and no redirect.
- [ ] `adb shell pm get-app-links ae.sharkx.yancrm` says `verified` for `tech.sharkx.ae`, for a build installed from the Play test track.
- [ ] On an iPhone with a TestFlight build, the test link opens the app.
- [ ] Any other page of `tech.sharkx.ae` still opens in the browser on both phones.

## S2 · The callback and the fallback page

**Callback** (`web/src/app/api/oauth/[platform]/callback/route.ts`)
- A state marked mobile goes to `/api/oauth/{platform}/app` on `APP_URL`. The target is fixed; nothing in the request can change it.
- The web cannot check the state's signature. The mark only chooses the redirect; the api does the real check (M16 S2).
- A state without the mark works exactly as today, cookie check included.

**Fallback page** (`/api/oauth/{platform}/app`, seen only when the app did not take the link)
- Text: "Go back to the YAN CRM app and try again. Nothing was connected." and a link to the web app. No Spectrum button, no code on the page.
- It never calls the api, never completes the sign-in and never redirects to `yancrm://`.
- It loads nothing from other sites, removes the code from the address bar, and answers with `no-store`, `no-referrer` and a strict CSP. This path skips `proxy.ts`, so the route sets these itself.
- The code and the state are not logged by us. Check what Railway keeps in its request logs, as for the callback today.

**Done when**
- [ ] Tests: a mobile state lands on the fixed address for each platform; a web state behaves as before; an unknown platform or a broken state never reaches the app address.
- [ ] The existing callback tests pass unchanged.
- [ ] The page works with JavaScript off, in all three languages, and at 200% text.

## S3 · The app takes the link

- Accept only `https`, host `tech.sharkx.ae` and the five exact paths. Ignore everything else, including the same path on `yancrm://`.
- Compare `state` with the one in memory, exactly. No sign-in under way, another platform or another state: drop it, call nothing, and show "That sign-in did not start in this app. Nothing was connected."
- Use the link once. A second arrival of the same link does nothing.
- If the app was closed meanwhile, the kept state is gone: "The sign-in expired before it finished. Try again."
- Signed out, or another person signed in: drop it. Do not keep it for after the sign-in.
- Never put the link, the code or the state in logs, crash reports or the navigation history.

**Done when**
- [ ] Unit tests cover each refusal above.
- [ ] Opening a copied app link from a chat or a mail connects nothing.

## S4 · Phones that cannot do this

| Phone | What the person gets |
|---|---|
| iOS 17.4 and later | Connect in the app |
| Older iOS | "Connect on the web": opens the client project's integrations page in the browser, signed in there |
| Android 12 and later | Connect in the app |
| Android 11 and older | "Connect on the web". When a link is not verified there, the phone may ask which app should open it, and that could be a harmful one |

"Connect on the web" opens `{webUrl}/p/{projectId}/integrations`. It uses the web's own cookie check, so it is as safe as today. After pull to refresh the connection shows in the app.

## What is left of the risk

- **Closed:** a harmful app cannot take the code by claiming `yancrm://`, because no code goes there.
- **Small and still open:** on Android 11 and older, a harmful app could offer itself for our `https` address and the person would have to pick it. We cannot block this from our side, because the attacker starts the sign-in elsewhere. Alex accepts it or asks for more.
- **Not covered:** a person who copies the full address out of the browser and sends it to someone. The code works once and only for a short time.
- Whoever controls `tech.sharkx.ae` or its DNS controls the link. Keep access to Cloudflare and Railway small.

## Tests

- Web: both files (shape, type, 404 without values, no sign-in needed), the callback and the fallback page.
- Api: M16 S2's refusals (a mobile state on the web route and the other way round).
- App: S3's refusals, and the phone check of S4.
- By hand, on a real iPhone and a real Android phone, with builds from TestFlight and the Play test track: every platform that is open, cancelling, no network on return, a link older than ten minutes, and the second test app of S0.
- The platforms only know the live address, so real sign-ins are tested on production with a test client project. Never with a real client's.

## Release order

1. Web: the two files. Check them on the live domain. This is safe on its own.
2. Api, then web: the marked state, the callback and the fallback page.
3. The new app build. Phones read the files when the app is installed or updated, so publish the files first.

- When a signing key changes, add the new fingerprint **before** the new build goes out and keep the old one until nobody uses it.
- If the domain ever changes, connecting in the app stops until the files, the platform consoles and a new app build are all changed.

## Needed from people

| Who | What |
|---|---|
| Alex | ~~Yes or no to this design~~ Agreed, told by Vansh on 2026-12-28. Alex reads the risk that is left before the setting is switched on |
| Vansh | ~~Approve `expo-web-browser` (M16)~~ Approved 2026-12-28, for M16 S2 only |
| Vansh | The Apple Team ID (Apple Developer, Membership) and the Play App Signing fingerprint, once both accounts exist |

## Out of scope

Opening leads, chats, invites or password resets in the app from a link (M1 D9 still holds: they open the web), links in push notifications, short links, and changing the addresses registered with the platforms.
