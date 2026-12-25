import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { BusinessHoursDay, BusinessType } from '../../contracts/projects.ts';
import { createdAt, pk, updatedAt } from '../../db/schema/columns.ts';
import { users } from '../auth/schema.ts';

/** The F1b shape, still held by rows created before migration 0003; toDailyHours() reads both. */
export type LegacyBusinessHours = { days: number[]; start: string; end: string };
/** Seven per-day windows (CONTRACTS businessHours), the shape every new row gets since 0003. */
export type BusinessHours = BusinessHoursDay[];

/** Mon–Fri 09:00–18:00, Saturday and Sunday closed: the default for a new client (F2b S2). */
export const DEFAULT_BUSINESS_HOURS: BusinessHours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day <= 5,
  from: '09:00',
  to: '18:00',
}));

// R5: Drizzle has no bytea helper in this repo; the icon is read and written as a Buffer.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

// A project is one client = the tenant. Its own `id` is the tenant key (policy key 'id' in migration 0002).
export const projects = pgTable(
  'projects',
  {
    id: pk(),
    name: text('name').notNull(),
    city: text('city'),
    industry: text('industry'),
    timezone: text('timezone').notNull().default('Asia/Dubai'),
    businessHours: jsonb('business_hours')
      .$type<BusinessHours | LegacyBusinessHours>()
      .notNull()
      .default(DEFAULT_BUSINESS_HOURS),
    firstReplyMinutes: integer('first_reply_minutes').notNull().default(15),
    // F12, R16: off keeps new leads unassigned even when the client has one user. Read only while Automation is on.
    roundRobin: boolean('round_robin').notNull().default(true),
    color: text('color'),
    // R5: the client's https origin and its stored icon. List and detail queries never select `favicon`.
    website: text('website'),
    favicon: bytea('favicon'),
    faviconType: text('favicon_type'),
    faviconAt: timestamp('favicon_at', { withTimezone: true }),
    // R16: b2b groups Contacts by company email domain; b2c lists one person each. Changeable in Settings.
    businessType: text('business_type').$type<BusinessType>().notNull().default('b2c'),
    // Unused since R16 (leads belong to client users, not to managers in turn). Kept: the column is in production.
    assignCursor: uuid('assign_cursor').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('projects_name_lower_idx').on(sql`lower(${t.name})`),
    check('projects_business_type_check', sql`${t.businessType} in ('b2b', 'b2c')`),
  ],
);
