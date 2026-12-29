import type { RegisterDeviceRequest } from '../../src/contracts/push.ts';
import { withSystem } from '../../src/lib/tenant/index.ts';
import { createSession } from '../../src/modules/auth/sessions.ts';
import { registerDevice } from '../../src/modules/push/devices.ts';

/** A phone of `userId`, registered as the app does it: with a session of its own. Returns that session's id. */
export async function registerPhone(
  userId: string,
  input: RegisterDeviceRequest,
  now?: Date,
): Promise<string> {
  const session = await withSystem(null, (tx) => createSession(tx, userId, 'active', new Date()));
  await registerDevice({ userId, sessionId: session.id }, input, now);
  return session.id;
}
