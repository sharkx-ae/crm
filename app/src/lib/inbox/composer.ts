import { WA_MAX_TEXT, WA_WINDOW_MS, type WaSendFailure } from '../../contracts/whatsapp.ts';
import { ApiError } from '../api/error.ts';

export { WA_MAX_TEXT };

/** Show the character counter from here on (the web does the same). */
export const NEAR_LIMIT = 3500;

export type ComposerBlock = 'window' | 'number' | null;

/**
 * Why the reply box is off, or null (R8): the number is not connected, or the customer's last message is 24 hours old
 * or older (WhatsApp allows a free-form reply only inside that window). `now` is a parameter so the edge is testable.
 * The api checks the same rules again.
 */
export function composerBlock(
  chat: { lastInboundAt: string | null; numberHealth: string },
  now: number,
): ComposerBlock {
  if (chat.numberHealth === 'broken' || chat.numberHealth === 'not_connected') return 'number';
  if (!chat.lastInboundAt || now - new Date(chat.lastInboundAt).getTime() >= WA_WINDOW_MS) {
    return 'window';
  }
  return null;
}

/** Failures a second try can fix (the api refuses Retry for the others). */
const RETRYABLE: ReadonlySet<WaSendFailure | 'unknown'> = new Set([
  'rate_limit',
  'unavailable',
  'unknown',
  'unconfirmed',
]);
export const canRetry = (failure: WaSendFailure | null | undefined): boolean =>
  RETRYABLE.has(failure ?? 'unknown');

/** A random version 4 id. It only has to make one message one message (a double tap, a retried request), so it needs no crypto. */
export function newRequestId(random: () => number = Math.random): string {
  const hex = (n: number) =>
    Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');
  const variant = (8 + Math.floor(random() * 4)).toString(16);
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

export type SendProblem = 'window_closed' | 'number_not_connected' | 'generic';

/** What went wrong with a send, as a code the screen translates. A refusal carries its reason (409 CONFLICT). */
export function sendProblem(error: unknown): SendProblem {
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    const reason = error.details?.reason;
    if (reason === 'window_closed' || reason === 'number_not_connected') return reason;
  }
  return 'generic';
}

/** The text to send: nothing but spaces is not a message. */
export const sendable = (text: string): boolean =>
  text.trim().length > 0 && text.length <= WA_MAX_TEXT;
