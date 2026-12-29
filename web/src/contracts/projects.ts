// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { email, healthState, source, userStatus } from './common.ts';

// F2a/F2b shapes (web plan §2.5, §4.2). A project is one client.
export const projectCity = z.enum(['Dubai', 'Abu Dhabi', 'Morocco']);

// R16. b2b: Contacts shows the people of one company (same email domain) as one contact. b2c: one person each.
export const businessType = z.enum(['b2b', 'b2c']);

// Token colours only (brand skill): the service always returns one.
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
// Canonical IANA names only. `new Intl.DateTimeFormat(…, { timeZone })` also takes "+04:00" and "asia/dubai",
// and Postgres reads "+04:00" POSIX-style (UTC-4), which would shift every "today" bucket by 8 hours.
// Node has the list (`Intl.supportedValuesOf`). Hermes, the phone app's engine, does not and would crash on load:
// there the shape of a canonical name (Area/Location or UTC, capitalised, no offsets) plus a formatter that accepts it
// gives the same answer for every real zone.
const ianaZones =
  typeof Intl.supportedValuesOf === 'function' ? new Set(Intl.supportedValuesOf('timeZone')) : null;
const canonicalZone = /^(UTC|[A-Z][A-Za-z_]*(\/[A-Za-z0-9_+-]+)+)$/;
const isIanaZone = (tz: string): boolean => {
  if (ianaZones) return ianaZones.has(tz);
  if (!canonicalZone.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const timezone = z.string().refine(isIanaZone, 'IANA time zone');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

// One entry per ISO weekday (1 = Monday … 7 = Sunday); seven different windows are possible.
export const businessHoursDay = z.object({
  day: z.number().int().min(1).max(7),
  open: z.boolean(),
  from: hhmm,
  to: hhmm,
});
export const businessHours = z
  .array(businessHoursDay)
  .length(7)
  .refine((days) => new Set(days.map((d) => d.day)).size === 7, 'one entry per weekday')
  .refine((days) => days.every((d) => !d.open || d.to > d.from), 'to must be after from');

// Project switcher rows (GET /projects/options): staff get all, a client only its own.
export const projectOption = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string().nullable(),
  industry: z.string().nullable(),
  color,
  timezone: z.string(),
  // R5: true when the client's site icon is stored; `faviconAt` versions the same-origin icon URL.
  hasFavicon: z.boolean(),
  faviconAt: z.string().datetime().nullable(),
});
export const projectOptionsResponse = z.object({ options: z.array(projectOption) });

// GET /projects/:id and the response of PATCH /projects/:id/settings.
export const projectDetail = projectOption.extend({
  businessHours,
  website: z.string().nullable(),
  businessType,
});

// Clients home (GET /projects): `totals` ignore the search so the KPI strip stays put.
export const projectHomeRow = projectOption.extend({
  newToday: z.number().int().nonnegative(),
  unreplied: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  /** Non-test leads in the client's last 7 / 28 calendar days (today included, the client's own time zone) and ever. */
  leads7d: z.number().int().nonnegative(),
  leads28d: z.number().int().nonnegative(),
  leadsAll: z.number().int().nonnegative(),
  integrations: z.array(z.object({ platform: source, status: healthState })),
});
export const projectsHomeResponse = z.object({
  totals: z.object({
    newToday: z.number().int().nonnegative(),
    unreplied: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    toFix: z.number().int().nonnegative(),
  }),
  rows: z.array(projectHomeRow),
});

// R5: an https origin with a dotted hostname, no credentials, no IP address. The value kept is the origin only.
const isIp = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
export const website = z
  .string()
  .trim()
  .max(200)
  .transform((value, ctx) => {
    let u: URL;
    try {
      u = new URL(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'website' });
      return z.NEVER;
    }
    const host = u.hostname.toLowerCase();
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      !host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.') ||
      isIp(host.replace(/^\[|\]$/g, ''))
    ) {
      ctx.addIssue({ code: 'custom', message: 'website' });
      return z.NEVER;
    }
    return `https://${host}`; // origin only: no port, path or query
  });

const name = z.string().trim().min(1).max(120);
export const createProjectRequest = z.object({
  name,
  city: projectCity,
  industry: z.string().trim().min(1).max(120),
  // The Add-client modal asks only for the email (mockup, decision D3); the invite name is derived from it when absent.
  // R6: optional. Absent means create the project and invite nobody. The inner shape is unchanged, so {} or a bad
  // email is still VALIDATION; only a missing key means "no invite".
  firstUser: z.object({ email, name: name.optional() }).optional(),
  website: website.optional(),
  /** Absent means b2c. */
  businessType: businessType.optional(),
});
// `firstUserStatus` (R17): `active` when the first user already had an account and simply joined, `invited` when an
// invite was sent. Absent without a first user.
export const createProjectResponse = z.object({
  projectId: z.uuid(),
  firstUserStatus: userStatus.optional(),
});

// The body also carries projectId (even though the path has it) so can() runs before any read.
export const updateProjectSettingsRequest = z.object({
  projectId: z.uuid(),
  timezone,
  businessHours,
});

// R5: set, change or clear the client's website. `null` or "" clears it.
export const updateProjectWebsiteRequest = z.object({
  projectId: z.uuid(),
  website: z.preprocess((v) => (v === '' ? null : v), website.nullable()),
});

// R16: change a client between B2B and B2C. Only how Contacts groups people changes; no record is touched.
export const updateProjectBusinessTypeRequest = z.object({
  projectId: z.uuid(),
  businessType,
});

// Edit a client's details (name, city, industry). Time zone and hours stay on Business hours, the website on its own form.
export const updateProjectDetailsRequest = z.object({
  projectId: z.uuid(),
  name,
  city: projectCity,
  industry: z.string().trim().min(1).max(120),
});

// R5: the stored icon, base64 (standard alphabet). Only these five types are ever stored.
export const projectFaviconResponse = z.object({
  mediaType: z.enum([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/x-icon',
    'image/svg+xml',
  ]),
  bytes: z.string().min(1),
});

// R5 S2: delete a client (super admin). The body repeats the path id so can() runs before any read.
export const deleteProjectRequest = z.object({ projectId: z.uuid() });
export const deleteProjectResponse = z.object({ ok: z.literal(true) });

export type BusinessType = z.infer<typeof businessType>;
export type UpdateProjectBusinessTypeRequest = z.infer<typeof updateProjectBusinessTypeRequest>;
export type ProjectCity = z.infer<typeof projectCity>;
export type BusinessHoursDay = z.infer<typeof businessHoursDay>;
export type ProjectOption = z.infer<typeof projectOption>;
export type ProjectOptionsResponse = z.infer<typeof projectOptionsResponse>;
export type ProjectDetail = z.infer<typeof projectDetail>;
export type ProjectHomeRow = z.infer<typeof projectHomeRow>;
export type ProjectsHomeResponse = z.infer<typeof projectsHomeResponse>;
export type CreateProjectRequest = z.infer<typeof createProjectRequest>;
export type CreateProjectResponse = z.infer<typeof createProjectResponse>;
export type UpdateProjectSettingsRequest = z.infer<typeof updateProjectSettingsRequest>;
export type UpdateProjectDetailsRequest = z.infer<typeof updateProjectDetailsRequest>;
export type UpdateProjectWebsiteRequest = z.infer<typeof updateProjectWebsiteRequest>;
export type ProjectFaviconResponse = z.infer<typeof projectFaviconResponse>;
export type DeleteProjectRequest = z.infer<typeof deleteProjectRequest>;
export type DeleteProjectResponse = z.infer<typeof deleteProjectResponse>;
