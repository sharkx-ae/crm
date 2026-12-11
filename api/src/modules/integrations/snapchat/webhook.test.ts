import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signSnapchatBody, verifySnapchatSignature } from './webhook.ts';

// The algorithm in Snap's guide: hex HMAC-SHA256 of `timestamp + "." + raw UTF-8 body`.
const SECRET = 'snap-hmac-for-the-unit-test';
const body = Buffer.from(
  '{"form_id":"f1000000-0000-4000-8000-000000000001","first_name":"Lina"}',
  'utf8',
);

describe('Snapchat webhook signature', () => {
  it('accepts a signature over the raw bytes and the timestamp', () => {
    const signed = signSnapchatBody(SECRET, body, '1740506902');
    expect(verifySnapchatSignature(SECRET, signed.timestamp, signed.signature, body)).toBe(true);
    expect(signed.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a missing timestamp, a missing signature, a tampered body and the wrong secret', () => {
    const signed = signSnapchatBody(SECRET, body, '1740506902');
    expect(verifySnapchatSignature(SECRET, undefined, signed.signature, body)).toBe(false);
    expect(verifySnapchatSignature(SECRET, signed.timestamp, undefined, body)).toBe(false);
    const tampered = Buffer.from(`${body.toString('utf8')} `);
    expect(verifySnapchatSignature(SECRET, signed.timestamp, signed.signature, tampered)).toBe(
      false,
    );
    expect(
      verifySnapchatSignature('another-secret-entirely', signed.timestamp, signed.signature, body),
    ).toBe(false);
  });

  it('accepts a timestamp from years ago: freshness is not checked', () => {
    // Snap's guide puts `t` in the HMAC and does not give a tolerance or a retry schedule.
    // A captured delivery stays verifiable. The same bytes and the same lead id are one person.
    const signed = signSnapchatBody(SECRET, body, '1000000000');
    expect(verifySnapchatSignature(SECRET, '1000000000', signed.signature, body)).toBe(true);
  });

  it('rejects a timestamp that is missing or not all digits', () => {
    const signed = signSnapchatBody(SECRET, body, '1740506902');
    expect(verifySnapchatSignature(SECRET, '1740506902x', signed.signature, body)).toBe(false);
    expect(verifySnapchatSignature(SECRET, '1740506902.5', signed.signature, body)).toBe(false);
    expect(verifySnapchatSignature(SECRET, '', signed.signature, body)).toBe(false);
  });

  it('matches the HMAC computed outside this module', () => {
    // Snap's printed Go sample hash does not match the body as printed (the JSON is line-wrapped).
    // This is the algorithm in that sample. It is not adjusted to hit the printed hash.
    const timestamp = '1740506902';
    const raw = body.toString('utf8');
    const hex = createHmac('sha256', SECRET).update(`${timestamp}.${raw}`).digest('hex');
    expect(hex).toBe('0ccfeeb49ad5fe40a59588abfa3fee8310ec9bf7fe171dc4b94268633f710d19');
    expect(signSnapchatBody(SECRET, body, timestamp).signature).toBe(hex);
  });

  it('compares the hex without caring about letter case', () => {
    const signed = signSnapchatBody(SECRET, body, '1740506902');
    expect(
      verifySnapchatSignature(SECRET, signed.timestamp, signed.signature.toUpperCase(), body),
    ).toBe(true);
  });
});
