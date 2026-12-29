import { describe, expect, it } from 'vitest';
import { isSourceCode, otherChannelOf, SOURCE_CODES, sourceLabel, sourceName } from './source.ts';

describe('source codes', () => {
  it('knows the nine sources of the api and nothing else', () => {
    expect(SOURCE_CODES).toHaveLength(9);
    expect(isSourceCode('google')).toBe(true);
    expect(isSourceCode('bing')).toBe(false);
  });
});

describe('otherChannelOf (same rule as the web)', () => {
  it('gives the typed utm_source of a website lead', () => {
    expect(otherChannelOf('website', { utm_source: ' Newsletter ' })).toBe('Newsletter');
  });

  it('is null when it is not a website lead, or nothing was typed', () => {
    expect(otherChannelOf('meta', { utm_source: 'x' })).toBeNull();
    expect(otherChannelOf('website', {})).toBeNull();
    expect(otherChannelOf('website', { utm_source: '  ' })).toBeNull();
  });
});

describe('source names (as the web names them, not the raw code)', () => {
  it('names every source the way the web does', () => {
    expect(SOURCE_CODES.map(sourceName)).toEqual([
      'Meta',
      'Google Ads',
      'YouTube',
      'TikTok',
      'Snapchat',
      'LinkedIn',
      'Organic',
      'WhatsApp direct',
      'CSV import',
    ]);
  });

  it('shows an unknown code as it came, and never throws', () => {
    expect(sourceName('bing')).toBe('bing');
  });

  it('shows the typed channel of a website lead with "Website form" under it', () => {
    expect(sourceLabel('website', { utm_source: 'Newsletter' })).toEqual({
      name: 'Newsletter',
      sub: 'Website form',
    });
    expect(sourceLabel('website', {})).toEqual({ name: 'Organic', sub: null });
    expect(sourceLabel('meta', { utm_source: 'x' })).toEqual({ name: 'Meta', sub: null });
  });
});
