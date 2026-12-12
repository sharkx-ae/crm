import { index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { createdAt, pk, tstz } from '../../../db/schema/columns.ts';
import { projectRef } from '../../../db/schema/refs.ts';

export type CsvSummary = {
  created: number;
  merged: number;
  skipped: number;
  already: number;
  skips?: { row: number; reason: 'no_contact' }[];
};

// Parsed rows waiting for the worker. Not a file and not R2. `rows` is PII: no route returns it.
// client_access is `none` (migration 0006): a client may import, but must not SELECT the raw rows.
export const csvImports = pgTable(
  'csv_imports',
  {
    id: pk(),
    projectId: projectRef(),
    status: text('status').notNull(),
    headers: jsonb('headers').$type<string[]>().notNull(),
    mapping: jsonb('mapping').$type<Record<string, string>>(),
    rows: jsonb('rows').$type<string[][]>().notNull(),
    cursor: integer('cursor').notNull().default(0),
    summary: jsonb('summary').$type<CsvSummary>().notNull().default({
      created: 0,
      merged: 0,
      skipped: 0,
      already: 0,
    }),
    error: text('error'),
    createdAt: createdAt(),
    finishedAt: tstz('finished_at'),
  },
  (t) => [index('csv_imports_finished_at_idx').on(t.finishedAt)],
);
