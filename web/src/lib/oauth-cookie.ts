// F5/F6: the cookie that ties the OAuth round trip to the browser that started it. Its value is the signed `state`
// the api put in the sign-in url; the callback route accepts a return only when the same value comes back.
// Every platform that signs in through OAuth: the hub, the wizard and the Server Actions all read this one list.
export const OAUTH_PLATFORMS = ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'] as const;
export type OauthPlatform = (typeof OAUTH_PLATFORMS)[number];

export const OAUTH_COOKIE = (platform: OauthPlatform): string => `sx_oauth_${platform}`;
export const OAUTH_COOKIE_TTL_SEC = 10 * 60;

export const oauthPlatform = (v: string): OauthPlatform | null =>
  (OAUTH_PLATFORMS as readonly string[]).includes(v) ? (v as OauthPlatform) : null;

/** The `state` carried by a sign-in url, or null. */
export const stateOfOauthUrl = (url: string): string | null => {
  try {
    return new URL(url).searchParams.get('state');
  } catch {
    return null;
  }
};
