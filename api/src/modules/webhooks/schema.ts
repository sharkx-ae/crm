import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { pk, tstz } from '../../db/schema/columns.ts';

// Raw inbound events, stored before processing. project_id is unknown until routing, so this is
// system-role-only (grants), not a tenant-policy table.
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: pk(),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    projectId: uuid('project_id'),
    payload: jsonb('payload').$type<unknown>().notNull(),
    receivedAt: tstz('received_at').notNull().defaultNow(),
    processedAt: tstz('processed_at'),
    error: text('error'),
    // F3b: lease taken by the worker while it processes the row (expires after 15 minutes), and the sweep's bookkeeping.
    claimedAt: tstz('claimed_at'),
    sweptAt: tstz('swept_at'),
    sweepCount: integer('sweep_count').notNull().default(0),
  },
  (t) => [
    unique('webhook_events_provider_external').on(t.provider, t.externalId),
    // The sweep and the sync watchdog read only the unprocessed tail.
    index('webhook_events_unprocessed_idx').on(t.receivedAt).where(sql`${t.processedAt} is null`),
    index('webhook_events_received_at_idx').on(t.receivedAt.desc()),
    index('webhook_events_project_provider_received_idx').on(
      t.projectId,
      t.provider,
      t.receivedAt.desc(),
    ),
    index('webhook_events_processed_at_idx')
      .on(t.processedAt)
      .where(sql`${t.processedAt} is not null`),
  ],
);
