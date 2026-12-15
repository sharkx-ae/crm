import { describe, expect, it } from 'vitest';
import { channelOf } from './channel.ts';

describe('channelOf', () => {
  it('is Google Ads for a gclid, whatever else the link says', () => {
    expect(channelOf('website', { gclid: 'abc', utm_source: 'newsletter' })).toEqual({
      kind: 'googleAds',
    });
  });

  it('is Google Ads for utm_source google on a paid medium, and for adwords / google_ads', () => {
    expect(channelOf('website', { utm_source: 'google', utm_medium: 'cpc' })).toEqual({
      kind: 'googleAds',
    });
    expect(channelOf('website', { utm_source: 'google_ads' })).toEqual({ kind: 'googleAds' });
    expect(channelOf('website', { utm_source: 'AdWords' })).toEqual({ kind: 'googleAds' });
  });

  it('keeps utm_source google without a paid medium as typed', () => {
    expect(channelOf('website', { utm_source: 'google', utm_medium: 'organic' })).toEqual({
      kind: 'other',
      name: 'google',
    });
  });

  it('is Meta for fbclid, facebook, instagram and fb', () => {
    expect(channelOf('website', { fbclid: 'x' })).toEqual({ kind: 'meta' });
    for (const s of ['facebook', 'Instagram', 'fb', 'ig']) {
      expect(channelOf('website', { utm_source: s })).toEqual({ kind: 'meta' });
    }
  });

  it('names the other ad platforms', () => {
    expect(channelOf('website', { utm_source: 'tiktok' })).toEqual({ kind: 'tiktok' });
    expect(channelOf('website', { utm_source: 'linkedin' })).toEqual({ kind: 'linkedin' });
  });

  it('shows an unknown utm_source as typed', () => {
    expect(channelOf('website', { utm_source: 'Mailchimp' })).toEqual({
      kind: 'other',
      name: 'Mailchimp',
    });
  });

  it('is null with no tracking value, and for any source but website', () => {
    expect(channelOf('website', { name: 'A' })).toBeNull();
    expect(channelOf('website', { utm_source: '  ' })).toBeNull();
    expect(channelOf('meta', { utm_source: 'google', gclid: 'x' })).toBeNull();
  });
});
