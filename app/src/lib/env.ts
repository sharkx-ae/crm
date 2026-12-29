import { z } from 'zod';

// The only reader of environment variables. Both are public by design: the app holds no secret.
// Expo inlines `process.env.EXPO_PUBLIC_*` only when written literally, so the reads stay literal below.
const envSchema = z.object({
  EXPO_PUBLIC_API_URL: z.url(),
  /** The web portal: password reset, invites and the privacy page open there (M1 spec D9). */
  EXPO_PUBLIC_WEB_URL: z.url().optional(),
});

export type AppEnv = { apiUrl: string; webUrl: string | undefined };

const trimSlash = (u: string) => u.replace(/\/+$/, '');

/** Pure, so it is testable. `dev` allows plain http (this computer, the local network); anything else must be https. */
export function parseEnv(raw: Record<string, string | undefined>, dev: boolean): AppEnv {
  const parsed = envSchema.safeParse({
    EXPO_PUBLIC_API_URL: raw.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_WEB_URL: raw.EXPO_PUBLIC_WEB_URL || undefined,
  });
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${names}. See app/.env.example.`);
  }
  const { EXPO_PUBLIC_API_URL: api, EXPO_PUBLIC_WEB_URL: web } = parsed.data;
  if (!dev) {
    for (const [name, url] of [
      ['EXPO_PUBLIC_API_URL', api],
      ['EXPO_PUBLIC_WEB_URL', web],
    ] as const) {
      if (url && !url.startsWith('https://'))
        throw new Error(`Invalid environment: ${name} must be https.`);
    }
  }
  return { apiUrl: trimSlash(api), webUrl: web ? trimSlash(web) : undefined };
}

let cached: AppEnv | undefined;
export function getEnv(): AppEnv {
  cached ??= parseEnv(
    {
      EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
      EXPO_PUBLIC_WEB_URL: process.env.EXPO_PUBLIC_WEB_URL,
    },
    __DEV__,
  );
  return cached;
}
