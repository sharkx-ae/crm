import { desc } from 'drizzle-orm';
import { index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz } from '../../db/schema/columns.ts';
import { ticketStatusEnum } from '../../db/schema/enums.ts';
import { projectRef } from '../../db/schema/refs.ts';
import { users } from '../auth/schema.ts';

// R19. client_access none: a client user reaches it only through the service (withProject), so it can never change a status.
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: pk(),
    projectId: projectRef(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    clientRequestId: uuid('client_request_id').notNull(),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: ticketStatusEnum('status').notNull().default('open'),
    statusChangedAt: tstz('status_changed_at'),
    statusChangedBy: uuid('status_changed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('support_tickets_request').on(t.projectId, t.createdBy, t.clientRequestId),
    index('support_tickets_project_status_idx').on(t.projectId, t.status, desc(t.createdAt)),
    index('support_tickets_status_idx').on(t.status, desc(t.createdAt)),
  ],
);
