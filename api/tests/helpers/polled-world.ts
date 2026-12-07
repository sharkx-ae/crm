import { randomUUID } from 'node:crypto';
import { parseKeyring } from '../../src/lib/crypto/index.ts';
import type { ResolvedSession } from '../../src/lib/http/route.ts';
import type { LeadAdapter } from '../../src/modules/integrations/_shared/adapter.ts';
import type { ConnectConfig } from '../../src/modules/integrations/connect/config.ts';
import type { World } from './db.ts';
import type { PolledPack } from './polled-pack.ts';
import { TEST_ENC_KEY } from './whatsapp.ts';

// F9b: setup the polled-platform suites share (connect, poll, health): a config with every platform's credentials, a super
// admin session, a log that collects what it is told, and "connect this client the real way".

export const polledCfg: ConnectConfig = {
  meta: null,
  google: null,
  tiktok: null,
  linkedin: { clientId: 'linkedin-client-id-test', clientSecret: 'linkedin-secret-for-tests' },
  snapchat: { clientId: 'snapchat-client-id-test', clientSecret: 'snapchat-secret-for-tests' },
  ring: parseKeyring(TEST_ENC_KEY),
  stateSecret: 'test-internal-token-0123456789abcdef-test',
  apiUrl: 'http://localhost:4000',
  appUrl: 'http://localhost:3000',
};

export const superSession = (w: World): ResolvedSession => ({
  userId: w.superAdmin,
  role: 'super_admin',
  projectIds: [],
  locale: 'en',
  stage: 'active',
  sessionId: randomUUID(),
  name: 'Super Admin',
  email: 'super-admin@test.local',
});

export function collectingLog() {
  const lines: string[] = [];
  return {
    lines,
    log: {
      warn: (o: Record<string, unknown>, m: string) => void lines.push(JSON.stringify([o, m])),
    },
  };
}

type Who = {
  adapter: LeadAdapter;
  session: ResolvedSession;
  projectId: string;
  cfg?: ConnectConfig;
};

/** Start, then come back from the platform's sign-in: the callback result and the state that was used. */
export async function signIn(
  who: Who,
  log: { warn(o: Record<string, unknown>, m: string): void },
  code = 'CODE',
) {
  const cfg = who.cfg ?? polledCfg;
  const oauth = who.adapter.oauth;
  if (!oauth) throw new Error('no oauth slot');
  const started = await oauth.start(who.session, who.projectId, cfg);
  const state = new URL(started.oauthUrl).searchParams.get('state') as string;
  const result = await oauth.callback(cfg, who.session, { code, state }, log);
  return { ...started, state, result };
}

/** Sign in, choose the first ad account, then `formCount` forms (1 or 2) of it. Returns the integration id. */
export async function connectFully(
  pack: PolledPack,
  who: Who,
  log: { warn(o: Record<string, unknown>, m: string): void },
  formCount: 1 | 2 = 1,
): Promise<string> {
  const cfg = who.cfg ?? polledCfg;
  const { integrationId, result } = await signIn(who, log);
  if (!result.connected) throw new Error(`sign-in failed: ${result.reason}`);
  await who.adapter.saveChoices?.(who.session, who.projectId, [pack.accountIds[0]], cfg);
  await who.adapter.saveChoices?.(who.session, who.projectId, pack.forms.slice(0, formCount), cfg);
  return integrationId;
}
