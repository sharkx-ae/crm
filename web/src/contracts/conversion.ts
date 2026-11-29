// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { conversionState, iso, leadStatus } from './common.ts';

// F11a. Settings → Conversion feedback (SHARKX staff only: `conversion.manage`). Rows carry no phone, email or payload.
export const conversionPlatform = z.enum(['meta', 'google']);

export const conversionEventsQuery = z.object({
  state: conversionState.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

export const conversionEventRow = z.object({
  id: z.uuid(),
  leadId: z.uuid(),
  /** The contact's display name, or null (the screen then shows a short id). */
  leadName: z.string().nullable(),
  status: leadStatus,
  platform: conversionPlatform,
  state: conversionState,
  attempts: z.number().int(),
  /** A short code such as `http_400_code_100` or `no dataset`; never a payload or personal data. */
  error: z.string().nullable(),
  createdAt: iso,
  sentAt: iso.nullable(),
});

export const conversionEventsPage = z.object({
  items: z.array(conversionEventRow),
  nextCursor: z.string().nullable(),
});

// A dataset (Pixel) id and its access token, generated in Meta Events Manager. The token is write-only.
export const saveMetaDatasetRequest = z.object({
  datasetId: z.string().regex(/^\d{5,24}$/),
  accessToken: z.string().min(20).max(1000),
});
export const metaDatasetResponse = z.object({ configured: z.literal(true), datasetId: z.string() });

export type ConversionEventsQuery = z.infer<typeof conversionEventsQuery>;
export type ConversionEventRow = z.infer<typeof conversionEventRow>;
export type ConversionEventsPage = z.infer<typeof conversionEventsPage>;
export type SaveMetaDatasetRequest = z.infer<typeof saveMetaDatasetRequest>;
export type MetaDatasetResponse = z.infer<typeof metaDatasetResponse>;
