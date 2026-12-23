import { describe, expect, it } from 'vitest';
import { WA_WINDOW_MS } from '../../contracts/whatsapp.ts';
import { ApiError } from '../api/error.ts';
import { canRetry, composerBlock, newRequestId, sendable, sendProblem } from './composer.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('composerBlock', () => {
  it('is open inside the 24 hour window on a connected number', () => {
    expect(
      composerBlock({ lastInboundAt: ago(WA_WINDOW_MS - 1), numberHealth: 'connected' }, NOW),
    ).toBe(null);
  });

  it('closes at exactly 24 hours, and when the customer never wrote', () => {
    expect(
      composerBlock({ lastInboundAt: ago(WA_WINDOW_MS), numberHealth: 'connected' }, NOW),
    ).toBe('window');
    expect(composerBlock({ lastInboundAt: null, numberHealth: 'connected' }, NOW)).toBe('window');
  });

  it('says the number is not connected before it says the window is closed', () => {
    for (const numberHealth of ['broken', 'not_connected']) {
      expect(composerBlock({ lastInboundAt: ago(WA_WINDOW_MS * 2), numberHealth }, NOW)).toBe(
        'number',
      );
    }
  });
});

describe('canRetry', () => {
  it('offers Retry only for failures a second try can fix', () => {
    expect(canRetry('rate_limit')).toBe(true);
    expect(canRetry('unconfirmed')).toBe(true);
    expect(canRetry(null)).toBe(true);
    expect(canRetry('window_closed')).toBe(false);
    expect(canRetry('file_rejected')).toBe(false);
  });
});

describe('newRequestId', () => {
  it('is a version 4 uuid the api accepts', () => {
    for (let i = 0; i < 50; i++) {
      expect(newRequestId()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });
  it('differs between calls', () => {
    expect(newRequestId()).not.toBe(newRequestId());
  });
});

describe('sendProblem', () => {
  it('reads the reason of a refusal', () => {
    const refuse = (reason: string) => new ApiError('CONFLICT', 409, { details: { reason } });
    expect(sendProblem(refuse('window_closed'))).toBe('window_closed');
    expect(sendProblem(refuse('number_not_connected'))).toBe('number_not_connected');
    expect(sendProblem(refuse('not_retryable'))).toBe('generic');
    expect(sendProblem(new ApiError('INTERNAL', 500))).toBe('generic');
    expect(sendProblem(new Error('x'))).toBe('generic');
  });
});

describe('sendable', () => {
  it('refuses blank text and text over the cap', () => {
    expect(sendable('  \n ')).toBe(false);
    expect(sendable('Hi')).toBe(true);
    expect(sendable('a'.repeat(4096))).toBe(true);
    expect(sendable('a'.repeat(4097))).toBe(false);
  });
});
