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

// F11b. The mapping table (Settings → Conversion feedback): per lead status, what is sent to each platform.
// For Meta `metaEvent` is the event name. For Google `googleEvent` is the id of the client's conversion action
// (Google has no event names). One switch per status covers both platforms; clearing a field turns that platform off.
export const conversionMappingStatuses = ['new', 'mql', 'sql', 'not_qualified'] as const;
export const metaEventName = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[A-Za-z0-9 _.:-]+$/);
export const googleConversionActionId = z.string().regex(/^\d{1,20}$/);

export const conversionMappingRow = z.object({
  status: leadStatus,
  metaEvent: z.string().nullable(),
  googleEvent: z.string().nullable(),
  enabled: z.boolean(),
});
export const conversionMappingsResponse = z.object({ items: z.array(conversionMappingRow) });
export const conversionMappingParams = z.object({ projectId: z.uuid(), status: leadStatus });
export const saveConversionMappingRequest = z.object({
  metaEvent: metaEventName.nullable(),
  googleEvent: googleConversionActionId.nullable(),
  enabled: z.boolean(),
});

export type ConversionMappingRow = z.infer<typeof conversionMappingRow>;
export type ConversionMappingsResponse = z.infer<typeof conversionMappingsResponse>;
export type SaveConversionMappingRequest = z.infer<typeof saveConversionMappingRequest>;
