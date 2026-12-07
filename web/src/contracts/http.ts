// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { changeKind, healthState, iso, source } from './common.ts';

// CONTRACTS §6. The api's /health also sends commit, appEnv and time; they are not part of the contract.
const checkState = z.enum(['ok', 'error', 'unknown']);

export const healthResponse = z.object({
  status: z.enum(['ok', 'error']),
  service: z.string(),
  version: z.string(),
  // Platform → worst state. A platform that is only `not_connected` is omitted (F14a).
  checks: z.object({
    db: checkState,
    queue: checkState,
    integrations: z.partialRecord(source, healthState),
  }),
  lastWebhookAt: iso.nullable(),
});

// GET /api/events?since=<cursor>. The cursor is a string because change_feed.id is a bigint.
// `refresh` is true when `since` is older than a pruned gap: the rows in between are gone, so the
// client reloads instead of trusting an incremental page (F14a).
export const eventsQuery = z.object({
  since: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
});

export const eventsResponse = z.object({
  cursor: z.string(),
  refresh: z.boolean(),
  changes: z.array(z.object({ kind: changeKind, projectId: z.uuid(), id: z.uuid() })),
});

export type HealthResponse = z.infer<typeof healthResponse>;
export type EventsQuery = z.infer<typeof eventsQuery>;
export type EventsResponse = z.infer<typeof eventsResponse>;
