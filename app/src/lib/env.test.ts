import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

describe('parseEnv', () => {
  it('accepts plain http in development and trims the trailing slash', () => {
    expect(parseEnv({ EXPO_PUBLIC_API_URL: 'http://localhost:4000/' }, true)).toEqual({
      apiUrl: 'http://localhost:4000',
      webUrl: undefined,
    });
  });

  it('requires https for a release build', () => {
    expect(() => parseEnv({ EXPO_PUBLIC_API_URL: 'http://api.example.com' }, false)).toThrow(
      'https',
    );
    expect(
      parseEnv(
        {
          EXPO_PUBLIC_API_URL: 'https://api.example.com',
          EXPO_PUBLIC_WEB_URL: 'https://app.example.com/',
        },
        false,
      ),
    ).toEqual({
      apiUrl: 'https://api.example.com',
      webUrl: 'https://app.example.com',
    });
  });

  it('refuses a missing or malformed api url, naming the variable and never its value', () => {
    expect(() => parseEnv({}, true)).toThrow('EXPO_PUBLIC_API_URL');
    expect(() => parseEnv({ EXPO_PUBLIC_API_URL: 'not a url' }, true)).toThrow(
      'EXPO_PUBLIC_API_URL',
    );
    try {
      parseEnv({ EXPO_PUBLIC_API_URL: 'not a url' }, true);
    } catch (e) {
      expect(String(e)).not.toContain('not a url');
    }
  });

  it('treats an empty web url as unset', () => {
    expect(
      parseEnv({ EXPO_PUBLIC_API_URL: 'http://localhost:4000', EXPO_PUBLIC_WEB_URL: '' }, true)
        .webUrl,
    ).toBeUndefined();
  });
});
