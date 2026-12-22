import type { WaSendFailure } from '../../contracts/whatsapp.ts';
import type { GraphError } from './graph.ts';

// R8: Meta's error codes → a failure code the UI translates. Pure, no logging. The numeric code is never stored: only the
// mapped reason, so a response or an alert cannot carry Meta's text.

/** Codes from Meta's Cloud API error list that this feature can meet when sending a text. */
const BY_CODE: Record<number, WaSendFailure> = {
  131047: 'window_closed', // re-engagement: more than 24 h since the customer's last message
  131026: 'not_on_whatsapp', // message undeliverable (not on WhatsApp, or has not accepted the terms)
  1013: 'not_on_whatsapp',
  131056: 'rate_limit', // pair rate limit: too many messages to this customer
  130429: 'rate_limit', // Cloud API throughput
  80007: 'rate_limit',
  4: 'rate_limit',
  17: 'rate_limit',
  32: 'rate_limit',
  613: 'rate_limit',
  131048: 'quality_limit', // spam rate limit (quality)
  131049: 'quality_limit', // Meta chose not to deliver to keep the ecosystem healthy
  131045: 'number_not_connected', // number not registered
  133010: 'number_not_connected',
  131031: 'number_not_connected', // account locked
  131042: 'payment',
  131053: 'file_rejected', // media upload error: Meta refused the file
  131052: 'file_rejected', // media could not be processed
  131030: 'not_on_whatsapp', // recipient not in the allowed list (sandbox numbers)
};

export function failureOf(code: number | null | undefined): WaSendFailure {
  return (code != null ? BY_CODE[code] : undefined) ?? 'unknown';
}

/** A failed row shows Retry only for trouble that can pass. */
export function isRetryable(f: WaSendFailure | string | null | undefined): boolean {
  return f === 'rate_limit' || f === 'unavailable' || f === 'unknown' || f === 'unconfirmed';
}

/** Failures that point at the number's standing, worth one alert email per number (the alert is rate-limited). */
export function isStandingProblem(f: WaSendFailure): boolean {
  return (
    f === 'quality_limit' || f === 'rate_limit' || f === 'payment' || f === 'number_not_connected'
  );
}

/** Meta trouble that the queue should retry: down, throttled, or a token it refused for now. */
export function isTransient(err: GraphError): boolean {
  if (err.kind === 'unavailable') return true;
  if (err.status === 429 || err.status === 401 || err.code === 190) return true;
  return failureOf(err.code) === 'rate_limit';
}

export function failureOfGraph(err: GraphError): WaSendFailure {
  if (err.kind === 'unavailable') return 'unavailable';
  if (err.code === 190 || err.status === 401) return 'number_not_connected';
  return failureOf(err.code);
}
