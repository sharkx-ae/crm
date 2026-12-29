// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';

// M4 (mobile push notifications). The phone registers an Expo push token, and keeps a small preference (pause, quiet
// hours). Payloads sent to the phone carry only a kind and ids, never a name, a number or a message (see
// modules/push/payload.ts). Additive: nothing here changes an existing shape.
export const pushPlatform = z.enum(['ios', 'android']);
export const expoPushToken = z.string().regex(/^(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]{10,}\]$/);

export const registerDeviceRequest = z.object({ token: expoPushToken, platform: pushPlatform });
export const removeDeviceRequest = z.object({ token: expoPushToken });

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

// Quiet hours are a wall-clock window in the person's own time zone (sent by the phone); both ends or neither.
export const pushPrefs = z
  .object({
    muted: z.boolean(),
    quietStart: hhmm.nullable(),
    quietEnd: hhmm.nullable(),
    timezone: z.string().min(1).max(64),
  })
  .refine((p) => (p.quietStart === null) === (p.quietEnd === null), {
    message: 'quiet hours need a start and an end, or neither',
    path: ['quietEnd'],
  });

export type PushPlatform = z.infer<typeof pushPlatform>;
export type RegisterDeviceRequest = z.infer<typeof registerDeviceRequest>;
export type RemoveDeviceRequest = z.infer<typeof removeDeviceRequest>;
export type PushPrefs = z.infer<typeof pushPrefs>;
