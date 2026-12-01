import {
  type ConversionEventsPage,
  type ConversionEventsQuery,
  type ConversionMappingsResponse,
  conversionEventsPage,
  conversionMappingsResponse,
} from '../../contracts/conversion.ts';
import { apiCall } from '../api/client.ts';

export type ConversionState = NonNullable<ConversionEventsQuery['state']>;

/** Settings → Conversion feedback (F11a, staff). One page of the log, newest first; `cursor` comes from the previous page. */
export async function getConversionEvents(
  projectId: string,
  q: { state?: ConversionState | undefined; cursor?: string | undefined } = {},
): Promise<ConversionEventsPage> {
  const query = new URLSearchParams({ limit: '25' });
  if (q.state) query.set('state', q.state);
  if (q.cursor) query.set('cursor', q.cursor);
  return apiCall(
    conversionEventsPage,
    `/projects/${projectId}/conversion-events?${query.toString()}`,
  );
}

/** Settings → Conversion feedback (F11b, staff). The four statuses and what each sends to Meta and to Google. */
export async function getConversionMappings(
  projectId: string,
): Promise<ConversionMappingsResponse> {
  return apiCall(conversionMappingsResponse, `/projects/${projectId}/conversion/mappings`);
}
