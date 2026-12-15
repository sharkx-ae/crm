import { boolean, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz } from '../../db/schema/columns.ts';
import { users } from '../auth/schema.ts';

// M4. Both tables belong to a person, not to a client project (no project_id), and are system-only by grants like
// `sessions` and `trusted_devices`: the web roles never read them, the api reaches them through withSystem.

// A phone that can be pushed to. The Expo push token is the key: a token seen on another account moves to it (the
// phone was signed into by someone else), and sign-out removes it.
export const deviceTokens = pgTable(
  'device_tokens',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    platform: text('platform').notNull(),
    lastSeenAt: tstz('last_seen_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('device_tokens_user_idx').on(t.userId)],
);

// Pause and quiet hours, per person. No row means the defaults: notifications on, no quiet hours.
export const pushPrefs = pgTable('push_prefs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  muted: boolean('muted').notNull().default(false),
  quietStart: text('quiet_start'),
  quietEnd: text('quiet_end'),
  timezone: text('timezone').notNull().default('UTC'),
  updatedAt: tstz('updated_at').notNull(),
});
