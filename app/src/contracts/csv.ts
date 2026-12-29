// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { mappingTarget } from './leads.ts';

// Where a CSV column goes: the form mapping targets plus the columns of the import template. The lead keeps one name
// (first + last name joined) and one phone (mobile, then phone, then corporate phone); the other numbers, the title
// and the company stay on the lead as custom answers under their column header.
export const csvTarget = z.enum([
  ...mappingTarget.options,
  'firstName',
  'lastName',
  'title',
  'mobile',
  'corporatePhone',
  'company',
]);
// Header → where the column goes. The job payload stays a looser record (jobs.ts); the worker re-parses
// with this schema and rejects the whole job if a value is not a CSV target.
export const csvMapping = z.record(z.string().min(1).max(200), csvTarget);
export const csvStageResponse = z.object({
  uploadId: z.uuid(),
  headers: z.array(z.string()).min(1).max(50),
  sample: z.array(z.string()),
  suggested: csvMapping,
  rowCount: z.number().int().min(1).max(10_000),
});
export const csvStartRequest = z.object({ projectId: z.uuid(), mapping: csvMapping });
export const csvImportResponse = z.object({
  uploadId: z.uuid(),
  status: z.enum(['staged', 'running', 'done', 'failed']),
  rowCount: z.number().int().nonnegative(),
  summary: z.object({
    created: z.number().int().nonnegative(),
    merged: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    already: z.number().int().nonnegative(),
  }),
  // Reason codes and row numbers only. Never a cell value.
  skips: z
    .array(
      z.object({
        row: z.number().int().positive(),
        reason: z.enum(['no_contact']),
      }),
    )
    .max(50),
});

export type CsvTarget = z.infer<typeof csvTarget>;
export type CsvMapping = z.infer<typeof csvMapping>;
export type CsvStageResponse = z.infer<typeof csvStageResponse>;
export type CsvStartRequest = z.infer<typeof csvStartRequest>;
export type CsvImportResponse = z.infer<typeof csvImportResponse>;
