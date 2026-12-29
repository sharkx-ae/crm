import { sql } from 'drizzle-orm';
import { index, pgTable, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz } from '../../db/schema/columns.ts';
import { notificationKindEnum } from '../../db/schema/enums.ts';
import { projectRef } from '../../db/schema/refs.ts';
import { users } from '../auth/schema.ts';

export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    projectId: projectRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: notificationKindEnum('kind').notNull(),
    refId: uuid('ref_id'),
    readAt: tstz('read_at'),
    // M4: set when the push job has dealt with the row (sent, skipped for mute, quiet hours or no device).
    pushedAt: tstz('pushed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_user_unread_idx').on(t.userId, t.readAt),
    index('notifications_unpushed_idx')
      .on(t.createdAt)
      .where(sql`${t.pushedAt} is null`),
    index('notifications_user_created_idx').on(t.userId, t.createdAt.desc()),
    index('notifications_user_project_created_idx').on(t.userId, t.projectId, t.createdAt.desc()),
  ],
);
