import { integer, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { tstz, updatedAt } from '../../db/schema/columns.ts';
import { tourStatusEnum } from '../../db/schema/enums.ts';
import { users } from '../auth/schema.ts';

// Not a tenant table: one row per person per tour, no project_id. RLS is hand-written in the migration.
export const userTourState = pgTable(
  'user_tour_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tourId: text('tour_id').notNull(),
    version: integer('version').notNull(),
    status: tourStatusEnum('status').notNull(),
    stepIndex: integer('step_index').notNull(),
    startedAt: tstz('started_at').notNull().defaultNow(),
    finishedAt: tstz('finished_at'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.tourId] })],
);
