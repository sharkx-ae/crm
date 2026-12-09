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

  it('compares the hex without caring about letter case', () => {
    const signed = signSnapchatBody(SECRET, body, '1740506902');
    expect(
      verifySnapchatSignature(SECRET, signed.timestamp, signed.signature.toUpperCase(), body),
    ).toBe(true);
  });
});
