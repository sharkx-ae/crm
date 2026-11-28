import { describe, expect, it } from 'vitest';
import { LOCALE_IN_URL } from '../contracts/common.ts';
import { appLink } from './links.ts';

describe('appLink', () => {
  it('follows LOCALE_IN_URL and trims a trailing slash on the app url', () => {
    const prefix = LOCALE_IN_URL ? '/en' : '';
    expect(appLink('https://app.example/', 'en', '/reset/tok')).toBe(
      `https://app.example${prefix}/reset/tok`,
    );
    expect(appLink('https://app.example', 'ar', '/accept-invite/tok')).toBe(
      `https://app.example${LOCALE_IN_URL ? '/ar' : ''}/accept-invite/tok`,
    );
  });
});
