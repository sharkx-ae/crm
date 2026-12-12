import { eq } from 'drizzle-orm';
import type { HealthState } from '../../../contracts/common.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import type { AdapterHealth } from '../_shared/adapter.ts';
import { healthOfExpiry, quietHealth } from '../_shared/health.ts';
import type { ConnectConfig } from '../connect/config.ts';
import { getToken } from '../connect/store.ts';
import { integrations } from '../hub/schema.ts';
import { listAdvertisers, TiktokError } from './api.ts';
import { NOTE_ACCESS, NOTE_ZIP } from './process.ts';
import { NOTE_WEBHOOK_OFF, OAUTH_REF, openSecret } from './service.ts';

// F9a · TikTok health (plan §4.6). `tiktokHealth` is a cheap read of our own tables, safe every 5 minutes. `tiktokRefresh`
// asks TikTok whether the token still works, about once an hour. F14a's job calls both and writes the result.

type Result = { status: HealthState; note: string | null };

const RANK: Record<HealthState, number> = {
  broken: 0,
  needs_attention: 1,
  not_connected: 2,
  connected: 3,
};
const worst = (candidates: Result[]): Result =>
  candidates.reduce((a, b) => (RANK[b.status] < RANK[a.status] ? b : a));

export async function tiktokHealth(
  ref: { projectId: string; integrationId: string },
  cfg: ConnectConfig,
  now: Date = new Date(),
  opts?: { sticky?: boolean },
): Promise<Result> {
  const ring = cfg.ring;
  const { projectId, integrationId } = ref;
  const state = await withSystem(projectId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(integrations)
      .where(eq(integrations.id, integrationId));
    if (!integration || integration.status === 'not_connected') return null;
    if (!ring) return { integration, token: null };
    return {
      integration,
      token: await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF }),
    };
  });
  if (!state) return { status: 'not_connected', note: null };
  const { integration, token } = state;
  if (
    opts?.sticky !== false &&
    integration.status === 'broken' &&
    integration.note === NOTE_ACCESS
  ) {
    return { status: 'broken', note: NOTE_ACCESS };
  }
  if (!token || !openSecret(token.value).advertiserId)
    return { status: 'not_connected', note: null };

  const candidates: Result[] = [];
  // A zip we could not read stays on the card. It is listed first so a quiet account does not hide it.
  if (integration.note === NOTE_ZIP) {
    candidates.push({ status: 'needs_attention', note: NOTE_ZIP });
  }
  candidates.push(
    healthOfExpiry(token.expiresAt, now),
    quietHealth(integration.lastDataAt, integration.createdAt, now),
  );
  // The webhook subscription was refused: leads still arrive by polling, but not at once. Say so in plain words.
  if (integration.note === NOTE_WEBHOOK_OFF) {
    candidates.push({ status: 'needs_attention', note: NOTE_WEBHOOK_OFF });
  }
  return worst(candidates);
}

/**
 * The platform probe: the advertiser list with the stored token. A refused token is `broken` (`tiktok_access`); TikTok
 * being down changes nothing. Skips (returns the database read) when the connection is not in `live` mode or has no token.
 */
export async function tiktokRefresh(
  ref: { projectId: string; integrationId: string },
  cfg: ConnectConfig,
): Promise<AdapterHealth> {
  const ring = cfg.ring;
  const app = cfg.tiktok;
  const { projectId, integrationId } = ref;
  const state =
    ring && app
      ? await withSystem(projectId, async (tx) => {
          const [integration] = await tx
            .select({ mode: integrations.mode })
            .from(integrations)
            .where(eq(integrations.id, integrationId));
          if (integration?.mode !== 'live') return null;
          const t = await getToken(tx, ring, { projectId, integrationId, accountRef: OAUTH_REF });
          return t ? openSecret(t.value) : null;
        })
      : null;
  if (!state || !app) return tiktokHealth(ref, cfg);
  try {
    await listAdvertisers(app, state.token);
  } catch (err) {
    if (!(err instanceof TiktokError)) throw err;
    if (err.kind === 'auth') return { status: 'broken', note: NOTE_ACCESS };
    // permission, rate limit, TikTok down: not proof the token is bad. Leave the connection as it is.
    return tiktokHealth(ref, cfg);
  }
  return tiktokHealth(ref, cfg, new Date(), { sticky: false });
}
