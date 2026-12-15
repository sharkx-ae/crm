import { describe, expect, it } from 'vitest';
import { otherChannelOf } from './channel.ts';

describe('otherChannelOf', () => {
  it('is the typed utm_source of a website lead', () => {
    expect(otherChannelOf('website', { utm_source: ' Mailchimp ' })).toBe('Mailchimp');
  });

  it('is null with no utm_source, or an empty one', () => {
    expect(otherChannelOf('website', { name: 'A' })).toBeNull();
    expect(otherChannelOf('website', { utm_source: '  ' })).toBeNull();
  });

  it('is null for any source but website: the api already resolved it', () => {
    expect(otherChannelOf('snapchat', { utm_source: 'snapchat' })).toBeNull();
    expect(otherChannelOf('meta', { utm_source: 'newsletter' })).toBeNull();
  });
});
