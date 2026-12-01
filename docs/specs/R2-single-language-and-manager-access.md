# R2 · Technical plan — English-only mode, and every manager sees every client

Owner: B (John) leads · A (Alex) owns the api email links and the contracts const · Release: hardening (no new PRD feature)
Tracker: **id not allocated yet** — `R2` follows the `R1:` commit precedent (`R1: hash password links only after the token is valid`); STATUS.md has no `R` ids. **Agree the id with Vansh before touching the tracker or STATUS.md.**
Written 2026-11-28 against `master` at `4dca941` (F3a + trusted-device pushed; F13a in the working tree).

## Goal

1. **One language.** The UI ships English only. The language switcher is gone from the screen, `/ar` and `/fr` 404, and the locale disappears from the URL (`/clients`, not `/en/clients`). Every piece of AR/FR and RTL machinery stays in the repo behind one flag, so bringing three languages back is a flag flip plus the catalogs.
2. **No per-manager client scoping, ever.** Every account manager reaches every client. This is already how the code behaves — the work is to *prove* it with tests and to write the invariant down so nobody builds the scoped version later.

## 0 · Starting point (read off the code, not the specs)

### Change 1 — what exists today

| Piece | State |
|---|---|
| `web/src/lib/i18n/routing.ts` | `defineRouting({ locales: ['en','ar','fr'], defaultLocale: 'en' })`, no `localePrefix` → next-intl defaults to `'always'`, hence `/en/...` in every URL. `Locale` is derived from `routing.locales`; `rtlLocales = ['ar']`; `dirOf()` |
| `web/src/app/[locale]/**` | Every page lives under the `[locale]` segment. No root `app/page.tsx` or `app/layout.tsx` — the locale layout is the only HTML shell |
| `web/src/app/[locale]/layout.tsx` | `generateStaticParams()` over `routing.locales`; `hasLocale(...) || notFound()`; `<html lang dir>`; Radix `DirectionProvider`; `NextIntlClientProvider` |
| `web/src/proxy.ts` | `createMiddleware(routing)` plus our own CSP / session / referrer work. The session guard redirects to `` `/${locale ?? defaultLocale}/login` `` |
| `web/src/components/shell/topbar.tsx` | `LanguageMenu` (globe button, `routing.locales.map`, `updateMe({locale})`, then `router.replace(pathname, { locale })`), rendered unconditionally between the project switcher and `MeBlock` |
| Hand-built locale paths (**12 sites**) | `lib/session.ts` (`landingPath` ×3, `requireSession` ×2), `lib/actions/auth.ts` (×5), `app/[locale]/(auth)/{code,login,reset}/page.tsx`, `app/[locale]/not-found.tsx`, `components/auth/{forbidden,link-expired}.tsx`, `components/shell/not-found-panel.tsx` |
| `web/src/lib/security.ts` | `classifyPath()` and `isMetaPath()` **already** treat the locale prefix as optional — no change needed for unprefixed URLs |
| api link builders (**3 + seed**) | `modules/auth/users.ts:65` `inviteLink()`, `modules/auth/service.ts:328` reset link, `db/seed-super-admin.ts:49`, all `` `${appUrl}/${locale}/...` `` |
| `users.locale` column + `PATCH /me` | `localeEnum('locale')` default `'en'`; `updateMeRequest = { locale }`; `locale` is in the session contract and in every email job payload |
| `messages/` | `en/` has 11 catalogs. **`ar/` and `fr/` contain `common.json` only** — AR/FR was never built (F2.6 / spec F2c is still `todo`), so hiding it costs nothing |
| Email templates | `api/src/lib/email/templates/*` already ignore the locale argument (`_locale`) and render English |
| Tests that assume a prefix | `web/src/proxy.test.ts` (loops `['en','ar','fr']`), `web/src/lib/session.test.ts` (`/en/clients`, `/ar/clients`, `/fr/p/.../overview`), `web/src/lib/security.test.ts`, `web/src/components/shell/shell.test.tsx` (3 tests drive the Language menu), api `users.test.ts` / `reset.test.ts` / `seed-super-admin.test.ts` (link assertions), **9 Playwright specs** — every `page.goto` is `/en/...`, and `screens.spec.ts`, `polish.spec.ts`, `leads.spec.ts`, `overview.spec.ts` each loop `for (const lang of ['en','ar'])` for RTL screenshots |

### Change 2 — what exists today

There is **no per-manager client scoping anywhere in the codebase**. Verified:

| Place | Behaviour |
|---|---|
| `api/src/contracts/session.ts` `can()` | `if (s.role === 'client') return projectIds.includes(projectId); return true;` — a manager passes for every project id |
| `actionRoles` | `manager` is in `ALL` or `STAFF` for every action except `project.create`, `user.manage`, `audit.read` (super admin only) |
| RLS (`migrations/0002_roles_rls.sql`, `lib/tenant/index.ts`) | `withTenant` sets `app.role`; the staff policies are not project-filtered. `project_members` is documented "client users only (staff see every project)" and carries no staff rows |
| `modules/projects/service.ts` | `listProjectOptions` / `getProjectDetail` filter by `projectIds` **only** when `role === 'client'` |
| `modules/projects/home.ts` | `select … from projects` with no actor filter — the Clients home and its totals span every client |
| `modules/projects/create.ts` | A new client has no manager field. `projects` has no `manager_id` |
| `web/src/components/clients/*` | No owner/manager column, filter or "my clients" toggle |
| `docs/PRD.md:17` | Manager = "Works on all clients" — the PRD already says it |

What **does** exist, and is a different thing we are **not** touching: per-**lead** ownership — `leads.owner_id`, round-robin via `projects.assign_cursor` + `nextManager()` (F4.3), the Owner column / filter and owner select, and the "no reply in N min → notify the lead's owner" alert. A lead having an owner does not stop any other manager reading or editing it.

**So change 2 ships zero behaviour change.** It is docs plus regression tests, and that is the point: a test that goes red the day someone adds project scoping to `can()`.

## 1 · Design decisions

| # | Decision | Why |
|---|---|---|
| D1 | **One flag, in `api/src/contracts/common.ts`:** `export const LOCALE_IN_URL = false;` | web and api both build locale paths. Contracts is the only file already shared (synced to `web/src/contracts`), so one flip changes both apps. Additive const, no Zod change, and `sync-contracts.mjs` is a plain file copy so a non-schema export is fine. **Tell Alex before the push** (contracts is shared) and give it its own `contracts:` commit |
| D2 | `ENABLED_LOCALES = ['en']`, `ALL_LOCALES = ['en','ar','fr']` in `routing.ts`; `type Locale` keeps the **full** union | `Locale` is used by `format.ts`'s `INTL` map, `dirOf`, `rtlLocales` and the api contract enum. Narrowing it to `'en'` would delete the AR/FR code paths we are keeping. `routing.locales` narrows; the type does not |
| D3 | `localePrefix: 'never'` and `localeDetection: false` | Drops the prefix. `localeDetection: false` stops next-intl picking a locale from `Accept-Language` or its own cookie — with one locale the result must be deterministic |
| D4 | **We** handle stale prefixes in `proxy.ts`, before `intl()`: `/en/x` → 308 to `/x`; `/ar/x` and `/fr/x` fall through (→ 404) | Do not depend on next-intl's internal rewrite behaviour for an unknown prefix. Old bookmarks, the seeded super-admin invite email and any link already sent keep working; AR/FR 404 as asked. ~6 lines, guarded by the flag |
| D5 | Keep the `src/app/[locale]/**` directory, the layout, `generateStaticParams` (now `[{locale:'en'}]`), `dirOf`, `rtlLocales`, the Radix `DirectionProvider` and the `pnpm lint` logical-CSS check | Zero file moves — a `git mv` of ~40 route files would make the diff unreadable and the revert risky. RTL stays correct by construction, so re-enabling AR does not mean re-auditing every screen |
| D6 | Keep `users.locale`, `PATCH /me`, `updateMeRequest`, the `locale` field in session and job payloads, and `messages/{ar,fr}/` | No migration, no contract break. A row with `locale='ar'` still resolves: `request.ts` already falls back to the default when `hasLocale` fails |
| D7 | Keep `LanguageMenu` and `shell.language.*`; render it as `{MULTI_LANGUAGE ? <LanguageMenu /> : null}` | The component, its strings and its three tests stay compiled and reviewable. Deleting it is what makes re-integration expensive |
| D8 | One helper, `web/src/lib/i18n/paths.ts` → `withLocale(path, locale?)`, replacing all 12 hand-built `` `/${locale}/…` `` sites | Today the prefix is spelled out in 12 places; after this it is spelled in one. A structure test forbids the raw template from coming back |
| D9 | Playwright: gate the `['en','ar']` screenshot loops on `ENABLED_LOCALES`, do not delete them | They come back with the flag. Deleting them loses the RTL design-review evidence |
| D10 | Change 2 is tests and docs only. **Do not** touch lead ownership or round-robin | Lead-level, in the PRD (F4.3), and not what was asked |
| D11 | F2.6 / spec F2c: **parked, not cut**. Add a `> Parked 2026-11-28` note at the top of `F2c-ar-fr-rtl.md`, mark F2.6 `deferred` in STATUS / tracker / `plan-data.js`, and note that the D18 string freeze is English-only | Vansh chose "park it, keep the spec". Pending the id question above |

## 2 · S1 · English-only mode (web)

**Files (John):**

```
api/src/contracts/common.ts            + export const LOCALE_IN_URL = false   (D1, own `contracts:` commit, tell Alex)
web/src/contracts/common.ts            regenerated: node scripts/sync-contracts.mjs
web/src/lib/i18n/routing.ts            ALL_LOCALES / ENABLED_LOCALES / MULTI_LANGUAGE / localePrefix
web/src/lib/i18n/paths.ts              NEW — withLocale()
web/src/proxy.ts                       stale-prefix redirect (D4); guard redirect via withLocale()
web/src/lib/session.ts                 landingPath + requireSession via withLocale()
web/src/lib/actions/auth.ts            5 redirects via withLocale()
web/src/app/[locale]/(auth)/{code,login,reset}/page.tsx, [locale]/not-found.tsx
web/src/components/auth/{forbidden,link-expired}.tsx
web/src/components/shell/not-found-panel.tsx
web/src/components/shell/topbar.tsx    {MULTI_LANGUAGE ? <LanguageMenu/> : null}
```

**`routing.ts` after the change** (the whole switch, in one readable block):

```ts
// Every locale the product supports. AR/FR are built-but-off (F2.6 parked 2026-11-28).
export const ALL_LOCALES = ['en', 'ar', 'fr'] as const;

// ─── SINGLE-LANGUAGE SWITCH ────────────────────────────────────────────────
// To bring Arabic and French back (see docs/specs/R2 §6):
//   1. ENABLED_LOCALES = ALL_LOCALES
//   2. LOCALE_IN_URL = true in api/src/contracts/common.ts, then sync-contracts
//   3. fill messages/{ar,fr}/*.json (spec F2c)
export const ENABLED_LOCALES = ['en'] as const satisfies readonly (typeof ALL_LOCALES)[number][];
export const MULTI_LANGUAGE = ENABLED_LOCALES.length > 1;
// ───────────────────────────────────────────────────────────────────────────

export const routing = defineRouting({
  locales: ENABLED_LOCALES,
  defaultLocale: 'en',
  localePrefix: LOCALE_IN_URL ? 'always' : 'never',
  localeDetection: LOCALE_IN_URL,
});

export type Locale = (typeof ALL_LOCALES)[number]; // the full union stays: format.ts, dirOf, the api enum
```

**`paths.ts`:**

```ts
/** `/login` normally; `/en/login` when the locale is back in the URL. The ONE place that spells the prefix. */
export const withLocale = (path: string, locale: string = routing.defaultLocale): string =>
  LOCALE_IN_URL ? `/${locale}${path}` : path;
```

**`proxy.ts`**, before the session guard:

```ts
// Old prefixed links (bookmarks, invite and reset emails already sent) keep working; /ar and /fr are not
// locales any more, so they fall through to 404 — which is what single-language mode means.
if (!LOCALE_IN_URL) {
  const [first, ...rest] = request.nextUrl.pathname.split('/').filter(Boolean);
  if (first === routing.defaultLocale) {
    const target = request.nextUrl.clone();
    target.pathname = `/${rest.join('/')}`;
    return NextResponse.redirect(target, 308);
  }
}
```

**Rules and edge cases**
- `src/app/api/**` is excluded by the proxy matcher and has no locale in its paths — untouched.
- `revalidatePath('/[locale]', 'layout')` in `lib/actions/projects.ts` still names the real directory — untouched.
- A user row with `locale = 'ar'` (none today; invites and the seed default to `'en'`) renders English: `request.ts` already falls back when `hasLocale` fails. `withLocale` ignores its argument while the flag is off, so `landingPath(me, 'ar')` cannot produce a dead `/ar/...` URL.
- `<html lang="en" dir="ltr">` on every page; `dirOf('ar')` keeps returning `'rtl'` and stays tested.
- The globe button frees ~90px in the topbar — re-check that the 360px bar still fits the project switcher (it had less room before, so this can only improve).

**Done when:** `/clients`, `/login` and `/p/<id>/leads` render; `/en/clients` 308s to `/clients`; `/ar/clients` and `/fr/clients` 404; no globe button anywhere; `grep -rn '\${locale}' web/src` returns only `paths.ts`.

**Tests**
- `web/src/proxy.test.ts`: paths lose `/en`; add `/en/p/<id>/integrations` → 308, and `/ar/...` gets no Facebook CSP and no special handling.
- `web/src/lib/session.test.ts`: `landingPath` → `/clients`, `/p/<id>/overview`, `/login`.
- `web/src/lib/security.test.ts`: add unprefixed `classifyPath` / `isMetaPath` cases; keep the prefixed ones (both helpers still accept either).
- `web/src/components/shell/shell.test.tsx`: gate the 3 Language-menu tests on `MULTI_LANGUAGE`; add one asserting the globe button is absent.
- **New** `web/src/lib/i18n/single-language.test.ts`: `routing.locales` is `['en']`; `ALL_LOCALES` still has all three and `dirOf('ar') === 'rtl'` (the parked code is alive); no source file outside `paths.ts` contains the `` `/${locale}` `` template.
- `web/src/app/locale-layout.test.ts` and `catalog-usage.test.ts`: unaffected (source-structure and English-catalog checks).

## 3 · S2 · English-only mode (api, Alex)

```
api/src/lib/links.ts            NEW — appLink(appUrl, locale, path) honouring LOCALE_IN_URL
api/src/modules/auth/users.ts   inviteLink() → appLink()
api/src/modules/auth/service.ts reset link → appLink()
api/src/db/seed-super-admin.ts  invite link → appLink()
```

```ts
/** Absolute app link. The locale prefix follows contracts LOCALE_IN_URL, so web and api never disagree. */
export const appLink = (appUrl: string, locale: string, path: string): string =>
  `${appUrl.replace(/\/$/, '')}${LOCALE_IN_URL ? `/${locale}` : ''}${path}`;
```

Email templates keep taking `_locale` and rendering English — no change.

**Done when:** a fresh invite email links to `https://app/accept-invite/<token>` and the reset email to `https://app/reset/<token>`. Update the link assertions in `users.test.ts`, `reset.test.ts` and `seed-super-admin.test.ts`.

## 4 · S3 · Lock manager access to every client (tests and docs)

No production code changes. Everything here is a tripwire.

**4.1 `can()` matrix (`api/src/contracts/session.test.ts`)** — add: for every action a manager holds, `can({ role:'manager', projectIds: [], stage:'active' }, action, <any random uuid>) === true`, and the same for `super_admin`; assert explicitly that `projectIds` is irrelevant for staff on every action. This is the cheap one: it fails the instant someone makes `can()` project-aware for staff.

**4.2 New `api/tests/http/manager-all-clients.test.ts`** (mirrors `client-isolation.test.ts`; the seed already gives 5 clients and that file already builds a `managerToken` from `seedUser({ role: 'manager' })`). A manager with **no relationship of any kind** to either client, against the real routes and real RLS:

- `GET /projects/options` → all 5 seeded clients.
- `GET /projects` (Clients home) → 5 rows, and the totals equal the sum over all 5.
- for **each** of Lumière and Pearl: `GET /projects/:id`, `/leads`, `/leads/:id`, `/contacts`, `/contacts/:id`, `/reports/overview` → 200 with `view === 'staff'`.
- project-scoped **writes** on a client the manager has nothing to do with: `POST /leads/:id/assign`, `POST /leads/:id/mark`, `PATCH /projects/:id/settings`, client-user invite → 200/201, with the audit row written.
- super-admin-only routes stay 403 for the manager (`POST /projects`, `/audit`, manager invite) — the one boundary that must *not* move.
- `withTenant({ role:'manager' })` reading `leads`, `contacts`, `wa_messages` returns rows from **every** project id.

**4.3 `api/tests/rls/isolation.test.ts`** — the existing `it('staff see the same tables')` runs the super admin only. Add the `manager` actor so all 19 registered tables are proven for a manager across both projects.

**4.4 `web`** — nothing to change. Add to `tests/e2e/client.spec.ts`: signed in as a manager, the Clients home lists all 5 seeded clients and the project switcher opens any of them.

**4.5 Docs** (the part that actually prevents the feature being built later):

- `docs/specs/CONTRACTS.md` §1, after "Super admin and manager: every project": *"There is no per-manager client assignment and none is planned: `projects` has no manager column and `project_members` holds client users only. A manager's `projectIds` is always `[]` and is never consulted for staff."*
- `docs/ARCHITECTURE.md` §4 (line 68, `project_members`): *"Staff rows in `project_members` are a bug: nothing reads them and the RLS policies do not join them."*
- `docs/PRD.md` **Cut**: *"Account managers limited to their own clients (per-manager client assignment) — every manager sees every client."*
- `docs/specs/F12-routing-automation.md`: one clarifying line that round-robin assigns **leads** to managers and never restricts which clients a manager may open.

**Done when:** `node scripts/verify.mjs --all` is green with the new suites, and those four docs say it.

## 5 · Commits, order, verification

| # | Commit | App | Dev |
|---|---|---|---|
| 1 | `contracts: add LOCALE_IN_URL (single-language mode)` + `node scripts/sync-contracts.mjs` | both | John proposes, **tells Alex first** |
| 2 | `R2: English-only mode (hide the switcher, drop the locale URL prefix)` | web | John |
| 3 | `R2: unprefixed email links` | api | Alex |
| 4 | `R2: e2e and screenshots on unprefixed paths` | web | John |
| 5 | `R2: lock manager access to every client (guard tests + docs)` | api + docs | John + Alex (the RLS test is Alex's file) |
| 6 | `R2: park F2.6 (Arabic and French strings)` | docs / tracker | John, **after the id is agreed** |

Gate on every push: `git pull --rebase` → `node scripts/verify.mjs --all` → push. Commits 2 and 4 also need `cd web && pnpm build && pnpm test:e2e` (the api must be up: `cd api && docker compose up -d` first). Commit 3 changes email links, so re-run the api invite and reset suites specifically.

No new dependency. No migration. No `db:generate`.

## 6 · Bringing Arabic and French back

1. `ENABLED_LOCALES = ALL_LOCALES` in `web/src/lib/i18n/routing.ts`.
2. `LOCALE_IN_URL = true` in `api/src/contracts/common.ts`, then `node scripts/sync-contracts.mjs`.
3. Fill `messages/ar/*.json` and `messages/fr/*.json` (spec F2c), and the AR/FR email templates.
4. The `MULTI_LANGUAGE`-gated tests and screenshot loops come back on their own (they are skipped, not deleted); un-park F2.6.

Nothing else: the `[locale]` routes, `withLocale`, `appLink`, `dirOf`, `rtlLocales`, the Radix direction provider, the logical-CSS lint rule, `LanguageMenu`, `users.locale` and `PATCH /me` are all still there and still compiled.

## 7 · Risks

| Risk | Mitigation |
|---|---|
| next-intl's handling of an unknown prefix under `localePrefix: 'never'` is not something to rely on | D4: we redirect `/en/*` ourselves in `proxy.ts` and let `/ar`, `/fr` fall through. Asserted in `proxy.test.ts`, not left to the library |
| A link already emailed (invite, reset) points at `/en/...` | The 308 in D4 keeps every one of them working |
| 9 Playwright specs × ~40 `page.goto('/en/...')` is the bulk of the diff | Mechanical `sed`, then one full `pnpm test:e2e` run. Keep it as its own commit (4) so a failure is easy to read |
| `shell.test.tsx` drives the Language menu in 3 tests | Gate them on `MULTI_LANGUAGE` (skipped, not deleted) and add one test asserting the globe button is absent while the flag is off |
| Change 2 ships no behaviour change, so it can look like nothing was done | The deliverable is the tripwire: §4.1 and §4.2 go red if per-manager scoping is ever introduced. Say that in the commit message |
| The `R2` id is not in STATUS.md | Agree the id with Vansh before commit 6 touches the tracker |

## 8 · Out of scope

- Lead ownership, round-robin assignment, `projects.assign_cursor`, the Owner column / filter, the owner select and the "notify the lead's owner" alert (F4.3, F12) — per-lead, unchanged.
- Removing `users.locale`, the `locale` enum, `PATCH /me` or the `messages/{ar,fr}` folders.
- Moving `src/app/[locale]/**` to an unsegmented tree.
- Translating anything. F2c stays parked.
