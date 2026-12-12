import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { createdAt, pk } from '../../db/schema/columns.ts';
import { projectRef } from '../../db/schema/refs.ts';

export const automationRules = pgTable(
  'automation_rules',
  {
    id: pk(),
    projectId: projectRef(),
    trigger: text('trigger').notNull(),
    conditions: jsonb('conditions').$type<Record<string, unknown>>().notNull().default({}),
    actions: jsonb('actions').$type<Record<string, unknown>[]>().notNull().default([]),
    enabled: boolean('enabled').notNull().default(true),
    runCount: integer('run_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('automation_rules_project_created_idx').on(t.projectId, t.createdAt, t.id),
    index('automation_rules_project_trigger_enabled_idx')
      .on(t.projectId, t.trigger, t.createdAt, t.id)
      .where(sql`${t.enabled} = true`),
  ],
);
