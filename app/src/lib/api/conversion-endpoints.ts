import type { LeadStatus } from '../../contracts/common.ts';
import {
  type ConversionEventsQuery,
  conversionEventsPage,
  conversionMappingRow,
  conversionMappingsResponse,
  type SaveConversionMappingRequest,
} from '../../contracts/conversion.ts';
import type { ApiClient } from './client.ts';
import { queryString } from './query-string.ts';

/** How many log rows one page asks for (M17 S3). */
export const LOG_PAGE = 50;

/** M17 S3. Spread into `createEndpoints`. */
export const conversionEndpoints = (client: ApiClient) => ({
  conversionMappings: (projectId: string) =>
    client.request(conversionMappingsResponse, `/projects/${projectId}/conversion/mappings`),
  saveConversionMapping: (
    projectId: string,
    status: LeadStatus,
    body: SaveConversionMappingRequest,
  ) =>
    client.request(conversionMappingRow, `/projects/${projectId}/conversion/mappings/${status}`, {
      method: 'PUT',
      body,
    }),
  conversionEvents: (
    projectId: string,
    query: { state?: ConversionEventsQuery['state']; cursor?: string | undefined } = {},
  ) =>
    client.request(
      conversionEventsPage,
      `/projects/${projectId}/conversion-events${queryString({ limit: LOG_PAGE, ...query })}`,
    ),
});
