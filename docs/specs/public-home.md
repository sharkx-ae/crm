# PH · Public home page
Owner: B (John) · web only (no api, no db) · Release: with the next web release · Tracker: none (not in the PRD, see below) · PRD: none

**Status of this spec:** written 2026-12-05 at the owner's request. It is not a PRD feature, so it is an Extra under CLAUDE.md ("anything not in the PRD is an Extra"). The reason it exists is compliance, not product: Google's OAuth verification and Meta's App Review both ask for a public home page that says what the app is and links to the privacy policy. Today `https://tech.sharkx.ae/` redirects every visitor to `/login`. John owns the app shell, so tell him before this is pushed.

## Goal
Anyone who opens `https://tech.sharkx.ae/` without signing in sees a short public page that says what the SHARKX CRM portal is, who it is for, which platforms it connects to, and links to Sign in, Privacy policy and Terms of service.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Public home at `/` for visitors without a session | none | 0.5 d |

## Shared by all sub-features
Tables touched: none · api routes: none · `can()` actions: none (a public page reads no tenant data) · audit: none · email: none.
Files: `web/src/app/[locale]/page.tsx`, `web/src/components/home/public-home.tsx`, `web/src/lib/security.ts` (+ test), `web/messages/en/legal.json` (a `home` block: the page is a public page, like the policies), e2e `web/tests/e2e/smoke.spec.ts`.

## S1 · Public home
**Person story:** As a Google or Meta reviewer, or a client opening the address for the first time, I can read what SHARKX CRM is and find the privacy policy without signing in, so the app is clearly described and I can reach Sign in.

**Screens (web):** route `/` (and `/en`).
- Signed-in visitor (`stage: active`): unchanged, redirected to its landing path (staff `/clients`, client its overview).
- Visitor in the code step (`pending_2fa`): unchanged, redirected to `/code`.
- Visitor with no session: the public home, in the same frame as the policy pages (top bar with the logo, Privacy policy, Terms of service and Sign in; 72rem column; footer line).
- Content, in this order: a red hero band with the one primary red button **Sign in**; **Who it is for** and **What it does** (two plain columns); **What you can do** (eight feature cards: every lead in one place, pipeline and tasks, client dashboard, WhatsApp chats (read-only), routing and automation, reports, results back to the platforms, roles and security); **What it connects to** (Meta Lead Ads, the WhatsApp Business app by QR (the portal never sends WhatsApp messages), Google Ads lead forms with conversion results, website forms and CSV; each connection is chosen and authorised by the client) with a line pointing to the Privacy policy. Only features that are built may be listed.
- States: no data, so no empty/loading/error states. RTL: logical Tailwind only; English first, AR/FR at the batch.
- Brand: SHARKX Red and Black only, light canvases, radius 16 cards, one primary red button, SVG icons only, no gradients. Name: SHARKX in headlines, SharkX in body.

**Server Actions → api routes:** none. The page calls `getSession()` (the existing `/me` call) only to decide between redirecting and rendering.

**Rules:**
- `classifyPath('/')` and `'/en'` change from `protected` to `public` in `web/src/lib/security.ts`, so the proxy no longer redirects a cookie-less visitor to `/login`. Nothing else changes: every other path keeps its class. The referrer policy for this page is the normal one (it carries no token).
- The page shows no tenant data, no counts, no names and no client list. It is the same for everyone.
- The page must not state anything the product does not do: no sending of WhatsApp messages, no ad management, no ad spend.
- No new dependency.

**Errors:** if the session lookup fails with anything other than "not signed in", the existing error boundary applies (unchanged behaviour of `getSession`).

**Done when:**
- [ ] A visitor without a session opening `/` sees the home page (status 200, no redirect), with Sign in, Privacy policy and Terms of service links that work.
- [ ] A signed-in staff or client user opening `/` still lands where the landing rule sends them; a user in the code step still goes to `/code`.
- [ ] The page has one `h1`, one primary red button, passes the brand QA checklist, and shows correctly at 360px and in RTL.
- [ ] Every string is in the catalog (`legal.home.*`); no hard-coded text.
- [ ] `classifyPath` tests updated: `/` and `/en` are public; every other expectation unchanged.

**Tests:** unit: `classifyPath` (updated); e2e (the home is an async server component, so its links and the one primary button are checked in the browser): the smoke test now expects the home page at `/` and a click on Sign in reaching `/login`; the stubbed shell test starts from `/login` instead of `/`.

## Dependencies
None. Legal pages (`/privacy`, `/terms`) already exist.

## Out of scope
Marketing copy, pricing, a contact form, a public sign-up, screenshots of client data, a blog, analytics or cookies, and a separate home page on `sharkx.ae` (that is the client's own site).
