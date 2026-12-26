# SHARKX Agency CRM

Multi-client CRM for ad agency SHARKX, shown to its users as **YAN CRM, powered by SHARKX** (rebrand R3, `docs/specs/R3-yan-crm-rebrand.md`): capture leads → follow up → client signs in and marks MQL/SQL/Not qualified → results sent to Meta/Google. Contract: SOW 2026-10-16. 21-day build, 2 devs (Alex = A "Pipes", John = B "Product"); Claude Code writes most of the code.

## Read on demand (don't load all)

- `docs/PRD.md`: features F1–F15 with acceptance criteria, Extras, Cut. Read only the F-section you build.
- `docs/ARCHITECTURE.md`: stack, folders, data model/RLS, contracts, auth, integrations, SOW deviations.
- `docs/specs/STATUS.md`: F-ids and sub-features. `docs/CONTACT-SHARKX.md`: client-facing note.
- Specs: `docs/specs/<id>-*.md` (one per spec), `docs/specs/CONTRACTS.md` (frozen shared shapes), `docs/specs/ORDER.md` (build order, days).
- Timeline: docs/plan.html (data in docs/plan-data.js)
- `docs/inputs/` (local only, git-ignored; get it from Vansh): SOW, mockup (UI truth), requirements. Open only to settle a conflict.
- **Brand skill (read before any UI, email or public-page work):** `skills/yan-crm-brand-guidelines/SKILL.md`. Palette, roles, type, radius, logo, charts, voice and QA checklist come from it and `assets/tokens.json`. The old mockup (`docs/inputs/sharkx-crm-mockup.html`) is the layout truth only; its SHARKX colours and type no longer apply. `skills/sharkx-brand-guidelines` still governs SHARKX's own documents and the platform apps (Meta, Google, TikTok, LinkedIn and Snapchat keep the name SHARKX CRM).

## Stack (details: ARCHITECTURE §1)

Three independent projects, each with its own `package.json`, lockfile and `node_modules`: `web/` (frontend: Next.js 16.4 BFF, Cache Components OFF), `api/` (backend: Fastify 5 + pg-boss worker) and `app/` (the phone app: Expo SDK 58, React Native, Expo Router; an Extra, specs `docs/specs/M0-mobile-app.md`, `M0d-mobile-design.md`, `M1-mobile-design-and-foundation.md`; mockups `docs/mobile/mockups.html`). `docs/` holds all docs, specs and inputs. Node 26.13.1 · TypeScript 6 strict · Tailwind + Radix · Drizzle + Postgres 18 (RLS) · next-intl · Resend · Biome · Vitest · Playwright. Railway: web, api, worker, Postgres (Europe West).

## Commands (no root package.json: run pnpm inside the app; Node 26.13.1 from .nvmrc)

- Local DB: `cd api && docker compose up -d` (Postgres :5433 + `sharkx_test`)
- **api** (`cd api`): `pnpm dev` (:4000) · `pnpm dev:worker` · `pnpm start` · `pnpm start:worker` · `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:studio` (`db:seed` arrives in F4a)
- **web** (`cd web`): `pnpm dev` (:3000) · `pnpm build` · `pnpm start` · e2e: `pnpm build && pnpm test:e2e` (starts api + web)
- **app** (`cd app`): `pnpm start` (Expo dev server; copy `.env.example` to `.env.local` first) · `pnpm bundle` (Metro export for iOS and Android, run before a PR) · `pnpm sync:brand` (theme and logo files are generated from the brand skill) · `npx expo-doctor`. Its extra checks (logical styles, hard-coded strings, no colour literals outside `src/theme`) run inside `pnpm lint`.
- In any app: `pnpm test` (Vitest; api needs the Docker Postgres) · `pnpm typecheck` · `pnpm lint` (Biome; web adds the logical-CSS check) · `pnpm format` · `pnpm check`
- Gate before every push (repo root): `node scripts/verify.mjs`. It runs `pnpm verify` (typecheck + lint + test) only in the apps your **commits** change (web only → web; api only → api; `api/src/contracts` → every app; docs → none; uncommitted files don't count) and the contracts sync check. `--plan` shows what would run, `--to master` compares with `master` (before bringing `app-changes` in), `--all` = every app; CI repeats it on every push to `master`.

## Layers and ownership

- web (pages, Server Actions, BFF route handlers; no DB) → HTTP via `web/src/lib/api` → api routes → `api/src/modules/<domain>/service.ts` → `api/src/db`. Worker calls the same services. Browser never calls the api. The one exception is the phone app (`app/`): it calls only the api's `/m/v1` route group (`api/src/modules/mobile`, declared with `channel: 'mobile'`: no internal token, `Authorization: Bearer` session, socket address). Every mobile route has a web twin with the same `can()` action, audit and schemas (parity test); spec `docs/specs/M2-M3-mobile-api-signin-leads.md`.
- Spec paths map: `src/app/api/**` → `api/src/routes`; other `src/app/**`, `src/components/**`, `messages/**` → `web/`; other `src/**` → `api/src/`; `src/contracts` → `api/src/contracts` (web gets a generated copy).
- Imports: relative with explicit `.ts`/`.tsx` extension (api/worker run on Node's native TypeScript); `@/` alias only inside `web`. Erasable syntax only (no enums/namespaces).
- **Ownership is by feature, full stack.** The dev who owns a spec builds it top to bottom: web screens, Server Actions, api routes, service, schema, tests. Who owns what and in which order: `docs/specs/ORDER.md`. Specs are written per sub-feature (`docs/specs/_TEMPLATE.md`); build one sub-feature at a time and tick its acceptance criteria.
- One owner per module. Use another dev's module only through its `index.ts`; change it only after telling them, in its own commit.
- **Alex:** `api/src/{db,worker}`, `lib/*`, CI, Railway config, and the features Access (auth), audit/queue/email, WhatsApp, hub and wizard, Meta Lead Ads, conversion feedback, health and alerts, security suite.
- **John:** the app shell and i18n, and the features workspace (clients, team, client users, settings), client dashboard, lead engine, leads/contacts/overview/reports, website/CSV, Google, pipeline/tasks, client marking, automation, audit viewer, TikTok/LinkedIn/Snapchat, Playwright.
- **Shared:** `api/src/contracts` (Zod; owner proposes and tells the other dev before pushing). Never edit `web/src/contracts` or `app/src/contracts` (generated): after any change run `node scripts/sync-contracts.mjs`. Also the `api/src/db/schema/index.ts` barrel (append-only).
- Single migration lane: schema lives in `modules/<x>/schema.ts`, migrations only in `api/src/db/migrations`; run `db:generate` only after `git pull --rebase`; push migration commits the same day they are generated; never edit a pushed migration.
- Git: **`master` is the working branch, `main` is the release branch** (production deploys from it). Nobody commits or pushes to `main` directly. Work on `master`: small commits pushed to `origin/master`, message prefix `<spec-id>: ...` (e.g. `F1a: add session contract`). Before every push: `git pull --rebase`, then `node scripts/verify.mjs` (runs verify in the apps you changed + contracts sync); push only when it passes. Contract changes go in their own `contracts:` commit and you tell the other dev. `master` must always be green: if CI goes red, fix it first. **Release:** when `master` is green and verified on staging, open a pull request `master` → `main` and merge it (fast-forward); production is then deployed from `main`. No other PRs.

## Conventions

- Errors: throw `AppError(code, status)` in services; one wrapper per Server Action/route maps it to a translated message or HTTP status. Unexpected: generic message + `error_log` + rate-limited alert email.
- Zod at every boundary (actions, routes, webhooks, env). Read env only via each app's `src/lib/env.ts`.
- Tenant data only via `withTenant()` (web) or `withSystem(projectId)` (worker, webhooks). Every mutation: `can()` check + audit row.
- Roles: `super_admin`, `manager`, `client` only (CONTRACTS §1; they don't nest). Client-role responses use client-safe projections; every new tenant table declares its `client_access` (ARCHITECTURE §4).
- Webhooks: verify signature → insert raw event (unique key) → return 200 → process via queue.
- UI follows `skills/yan-crm-brand-guidelines` (SKILL.md golden rules): **dark by default** (`<html data-theme="yan-dark">`), YAN palette only, components use the **role utilities** (`bg-role-panel`, `text-role-ink`, `text-role-accent` ...) and the palette (`bg-yan-indigo`), never a hex; panels radius 20, controls and buttons radius 14, sentence-case buttons, **one Spectrum primary button per view with a Deep Void label** (never white), Indigo table headers with mono caps labels, max 6 KPI tiles with light Sora numerals, charts ≤5 series from `chart-theme.json`, SVG icons at 1.5 stroke (no emoji), gradients only the three of the guide (Spectrum, Depth, Daylight), 3px focus ring from the `focus` role, fonts Sora (headings and numerals: `font-heading`, `font-display`, `font-numeral`), Manrope (interface) and JetBrains Mono (labels: `yan-label`). Name **YAN CRM**; tagline **One is more.** only (never with a benefit line on the same surface); "Powered by SHARKX" as a plain text label. Logos only through `<YanLogo>` (lockup at least 96 px, monogram at least 24 px, never both on one surface) and the real files in `web/public/brand`. Don't invent colours; take tokens from `skills/yan-crm-brand-guidelines/assets/tokens.json`.
- UI: Tailwind logical properties only (`ms-`, `ps-`, `start-`, `text-start`). Strings live in `messages/<locale>/<module>.json`; English first, AR/FR batch at the D18 freeze.
- Names: DB snake_case plural tables; TS camelCase; components PascalCase; files kebab-case; UUID ids; UTC `timestamptz`; IANA time zones.
- Biome is the only linter/formatter. Tests beside code (`*.test.ts`); fixtures in `tests/fixtures`.
- Logs: JSON to stdout with request id; never PII.
- Done per push: `node scripts/verify.mjs` passes · `can()` + audit · strings in catalog · RTL checked · no new dependency.

## Never

- No features beyond the spec. Anything not in the PRD is an Extra: ask first, and only after F1–F15 are done.
- No new dependencies without asking.
- No tenant query outside the helpers; no BYPASSRLS; no caching of tenant data (`use cache`, fetch cache, `unstable_cache`).
- No bulk, broadcast, scheduled or automated WhatsApp sending (R8 allows only a one-to-one reply inside the 24 h window, by staff or by the client's own users, with text or one photo, video or document (R15); specs `docs/specs/R8-whatsapp-send-message.md`, `docs/specs/R15-whatsapp-media-and-documents.md`), no ad spend, campaign management, calling or white-label (SOW out of scope).
- No PII, tokens or message bodies in logs, alerts or error text. Tokens only AES-256-GCM encrypted. No secrets in git.
- No skipping webhook signature checks; no processing before the raw event is stored.
- No "SHARKX CRM" or "SharkX CRM" as the product name in the portal, emails or public pages, and no change to what the platforms see: cookie names, the `forms.js` snippet and its attributes, `CRM_NAME` in `conversion/meta-capi.ts`, the platform consoles and every redirect and webhook URL stay as they are (R3 §2).
- No physical-direction Tailwind (`ml-`, `pl-`, `left-`, `text-left`); no hard-coded UI strings.
- No edits in the other dev's modules, or in `contracts/`, without telling them first.
- No `db:migrate` against production from a laptop; no hand-editing merged migrations.
- No push to `master` before `node scripts/verify.mjs` passes; no direct commit or push to `main` (it only changes through the `master` → `main` release PR); no force-push on either branch. GitHub CI is paused (billing), so that script is the only gate.

## Tracker (tracker/)

- Never edit tracker/index.html or tracker-data.js by hand. Use: node scripts/track.js <ID> --status <s> --pct <n> --note "<max 10 words>"
- Update only: (1) when starting a spec (`now`), (2) at each acceptance-criteria milestone, (3) when a spec is done (pct 100, status done).
- Not after every edit. One command per update. Notes max 10 words.
- Feature IDs come from docs/specs/STATUS.md. Don't invent new IDs; ask first.
- Don't read the tracker files unless asked. Run `node scripts/track.js list` if you need status.
