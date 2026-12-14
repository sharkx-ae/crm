import { z } from 'zod';

// The only reader of environment variables. Both are public by design: the app holds no secret.
// Expo inlines `process.env.EXPO_PUBLIC_*` only when written literally, so the reads stay literal below.
const envSchema = z.object({
  EXPO_PUBLIC_API_URL: z.url(),
  /** The web portal: password reset, invites and the privacy page open there (M1 spec D9). */
  EXPO_PUBLIC_WEB_URL: z.url().optional(),
  /** Development only: show the "continue as client / staff" buttons (needs MOBILE_DEV_LOGIN=true on a local api). */
  EXPO_PUBLIC_DEV_BYPASS: z.enum(['true', 'false']).optional(),
});

export type AppEnv = { apiUrl: string; webUrl: string | undefined; devBypass: boolean };

const trimSlash = (u: string) => u.replace(/\/+$/, '');

/** Pure, so it is testable. `dev` allows plain http (localhost, LAN); anything else must be https. */
export function parseEnv(raw: Record<string, string | undefined>, dev: boolean): AppEnv {
  const parsed = envSchema.safeParse({
    EXPO_PUBLIC_API_URL: raw.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_WEB_URL: raw.EXPO_PUBLIC_WEB_URL || undefined,
    EXPO_PUBLIC_DEV_BYPASS: raw.EXPO_PUBLIC_DEV_BYPASS || undefined,
  });
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${names}. See app/.env.example.`);
  }
  const {
    EXPO_PUBLIC_API_URL: api,
    EXPO_PUBLIC_WEB_URL: web,
    EXPO_PUBLIC_DEV_BYPASS: bypass,
  } = parsed.data;
  // The password-free buttons exist in development builds only: a release build with the flag set does not start.
  if (!dev && bypass === 'true') {
    throw new Error(
      'Invalid environment: EXPO_PUBLIC_DEV_BYPASS must not be set in a release build.',
    );
  }
  if (!dev) {
    for (const [name, url] of [
      ['EXPO_PUBLIC_API_URL', api],
      ['EXPO_PUBLIC_WEB_URL', web],
    ] as const) {
      if (url && !url.startsWith('https://'))
        throw new Error(`Invalid environment: ${name} must be https.`);
    }
  }
  return {
    apiUrl: trimSlash(api),
    webUrl: web ? trimSlash(web) : undefined,
    devBypass: dev && bypass === 'true',
  };
}

let cached: AppEnv | undefined;
export function getEnv(): AppEnv {
  cached ??= parseEnv(
    {
      EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
      EXPO_PUBLIC_WEB_URL: process.env.EXPO_PUBLIC_WEB_URL,
      EXPO_PUBLIC_DEV_BYPASS: process.env.EXPO_PUBLIC_DEV_BYPASS,
    },
    __DEV__,
  );
  return cached;
}
