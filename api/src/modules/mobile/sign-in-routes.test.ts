import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rawClient, seedWorld, type World } from '../../../tests/helpers/db.ts';
import { INTERNAL_TOKEN, testEnv } from '../../../tests/helpers/env.ts';
import {
  asSession,
  freshIp,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { metaTestEnv } from '../../../tests/helpers/whatsapp.ts';
import { buildApp } from '../../app.ts';
import { hubResponse, oauthCompleteResponse, startConnectResponse } from '../../contracts/hub.ts';
import { getPool } from '../../db/index.ts';
import { memoryTransport, setEmailTransport } from '../../lib/email/index.ts';
import { routeSpecs } from '../../lib/http/route.ts';
import { STATE_TTL_MS, signState, verifyState } from '../integrations/connect/state.ts';
import { setGoogleFetch } from '../integrations/google/oauth.ts';
import { setLinkedinFetch } from '../integrations/linkedin/api.ts';
import { setSnapchatFetch } from '../integrations/snapchat/api.ts';
import { setTiktokFetch } from '../integrations/tiktok/api.ts';
import { setGraphFetch } from '../whatsapp/graph.ts';

// M16 S2, M20: signing in to a platform from the phone. Real routes and database; every platform is a stub that counts
// its calls, so a refusal is proved to reach no platform and to store nothing.
const PLATFORMS = ['meta', 'google', 'tiktok', 'linkedin', 'snapchat'] as const;
type Platform = (typeof PLATFORMS)[number];

const env = (on: boolean) => {
  const base = metaTestEnv();
  return testEnv({
    META_APP_ID: base.META_APP_ID as string,
    META_APP_SECRET: base.META_APP_SECRET as string,
    META_WEBHOOK_VERIFY_TOKEN: base.META_WEBHOOK_VERIFY_TOKEN as string,
    TOKEN_ENC_KEY: base.TOKEN_ENC_KEY as string,
    GOOGLE_CLIENT_ID: 'test-google-client',
    GOOGLE_CLIENT_SECRET: 'test-google-secret',
    TIKTOK_APP_ID: 'test-tiktok-app',
    TIKTOK_APP_SECRET: 'test-tiktok-secret',
    LINKEDIN_CLIENT_ID: 'test-linkedin-client',
    LINKEDIN_CLIENT_SECRET: 'test-linkedin-secret',
    SNAPCHAT_CLIENT_ID: 'test-snapchat-client',
    SNAPCHAT_CLIENT_SECRET: 'test-snapchat-secret',
    ...(on ? { MOBILE_PLATFORM_CONNECT: 'true' } : {}),
  });
};

let on: FastifyInstance;
let off: FastifyInstance;
let w: World;
const raw = rawClient();
const mail = memoryTransport();
const who = { super: '', manager: '', client: '', foreignClient: '' };
const ids = { manager: '', super: '' };
let platformCalls = 0;
const refuse = async () => {
  platformCalls += 1;
  return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
};

const phone = (app: FastifyInstance, url: string, token: string | null, body?: unknown) =>
  app.inject({
    method: body === undefined ? 'GET' : 'POST',
    url: `/m/v1${url}`,
    payload: body as object | undefined,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: freshIp(),
  });
const web = (app: FastifyInstance, url: string, token: string, body: unknown) =>
  app.inject({ method: 'POST', url, payload: body as object, headers: asSession(token) });

const connectPhone = (platform: string, token: string | null, projectId = w.a.projectId) =>
  phone(on, `/projects/${projectId}/integrations/${platform}/connect`, token, { projectId });
const complete = (platform: Platform, token: string | null, body: object, app = on) =>
  phone(app, `/oauth/${platform}/complete`, token, body);
const stateOf = (res: { json: () => unknown }) =>
  new URL(startConnectResponse.parse(res.json()).oauthUrl as string).searchParams.get(
    'state',
  ) as string;
const phoneState = async (platform: Platform, token = who.manager) =>
  stateOf(await connectPhone(platform, token));
const webState = async (platform: Platform, token = who.manager) =>
  stateOf(
    await web(on, `/projects/${w.a.projectId}/integrations/${platform}/connect`, token, {
      projectId: w.a.projectId,
    }),
  );

const stored = async () =>
  (
    await raw.query<{ tokens: number; rows: number }>(
      `select (select count(*)::int from integration_tokens where project_id = $1) as tokens,
              (select count(*)::int from audit_log where project_id = $1
                 and action in ('integration.connected', 'integration.reconnected')) as rows`,
      [w.a.projectId],
    )
  ).rows[0];
const started = async () =>
  (
    await raw.query<{ n: number }>(
      `select count(*)::int as n from audit_log where project_id = $1 and action = 'integration.connect_started'`,
      [w.a.projectId],
    )
  ).rows[0]?.n;

/** Refused before anything: the plain `denied`, no call to the platform, nothing stored. */
async function expectDenied(call: () => ReturnType<typeof complete>): Promise<void> {
  const before = await stored();
  platformCalls = 0;
  const res = await call();
  expect(res.statusCode, res.body).toBe(200);
  expect(oauthCompleteResponse.parse(res.json())).toEqual({
    projectId: null,
    connected: false,
    reason: 'denied',
  });
  expect(platformCalls).toBe(0);
  expect(await stored()).toEqual(before);
}

beforeAll(async () => {
  await raw.connect();
  setEmailTransport(mail);
  off = await buildApp(env(false));
  await off.ready();
  on = await buildApp(env(true));
  await on.ready();
  w = await seedWorld();
  const superAdmin = await signInSuperAdmin(on, mail);
  who.super = superAdmin.token;
  ids.super = superAdmin.id;
  const manager = await seedUser({ role: 'manager' });
  ids.manager = manager.id;
  who.manager = (await signIn(on, mail, manager.email)).token;
  who.client = (
    await signIn(on, mail, (await seedUser({ role: 'client', projectId: w.a.projectId })).email)
  ).token;
  who.foreignClient = (
    await signIn(on, mail, (await seedUser({ role: 'client', projectId: w.b.projectId })).email)
  ).token;
});
afterAll(async () => {
  await on.close();
  await off.close();
  await raw.end();
  setEmailTransport(undefined);
  await getPool().end();
});
beforeEach(async () => {
  await raw.query('delete from rate_limits'); // the sign-in limit counts per person, across these tests
  setGraphFetch(refuse);
  setGoogleFetch(refuse);
  setTiktokFetch(refuse);
  setLinkedinFetch(refuse);
  setSnapchatFetch(refuse);
  platformCalls = 0;
});
afterEach(() => {
  setGraphFetch(undefined);
  setGoogleFetch(undefined);
  setTiktokFetch(undefined);
  setLinkedinFetch(undefined);
  setSnapchatFetch(undefined);
});

describe('the setting is off', () => {
  it.each(PLATFORMS)(
    '%s: no sign-in is started from the phone, and nothing is written',
    async (platform) => {
      const before = await started();
      for (const token of [who.super, who.manager, who.client]) {
        const res = await phone(
          off,
          `/projects/${w.a.projectId}/integrations/${platform}/connect`,
          token,
          {
            projectId: w.a.projectId,
          },
        );
        expect(res.statusCode, res.body).toBe(422);
        expect(res.json().error.details.reason).toBe('phone_sign_in_off');
        expect(res.body).not.toContain('oauth');
      }
      expect(await started()).toBe(before);
    },
  );

  it.each(PLATFORMS)(
    '%s: none is finished either, not even with a good phone state',
    async (platform) => {
      // Started while it was on; switched off before the person came back.
      const state = await phoneState(platform);
      const before = await stored();
      platformCalls = 0;
      const res = await complete(platform, who.manager, { code: 'CODE', state }, off);
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json().error.details.reason).toBe('phone_sign_in_off');
      expect(platformCalls).toBe(0);
      expect(await stored()).toEqual(before);
    },
  );

  it('the hub does not say the phone can sign in, and the website form still starts', async () => {
    const res = await phone(off, `/projects/${w.a.projectId}/integrations`, who.manager);
    expect(hubResponse.parse(res.json()).phoneSignIn).toBeUndefined();
    const site = await phone(
      off,
      `/projects/${w.a.projectId}/integrations/website/connect`,
      who.manager,
      {
        projectId: w.a.projectId,
      },
    );
    expect(site.statusCode, site.body).toBe(200);
  });

  it('the web sign-in does not depend on it', async () => {
    const start = await web(
      off,
      `/projects/${w.a.projectId}/integrations/meta/connect`,
      who.manager,
      {
        projectId: w.a.projectId,
      },
    );
    platformCalls = 0;
    await web(off, '/oauth/meta/complete', who.manager, { code: 'CODE', state: stateOf(start) });
    expect(platformCalls).toBeGreaterThan(0);
  });
});

describe('the setting is on', () => {
  it('both sign-in routes are phone routes beside their web twins', () => {
    for (const label of [
      'POST /m/v1/projects/:projectId/integrations/:platform/connect',
      'POST /m/v1/oauth/:platform/complete',
    ]) {
      expect(routeSpecs.get(label)?.channel, label).toBe('mobile');
      expect(routeSpecs.has(label.replace(' /m/v1', ' ')), label).toBe(true);
    }
  });

  it('the hub says the phone can sign in, to every role of the project', async () => {
    for (const token of [who.super, who.manager, who.client]) {
      const res = await phone(on, `/projects/${w.a.projectId}/integrations`, token);
      const body = hubResponse.parse(res.json());
      expect(body.phoneSignIn).toBe(true);
      const twin = await on.inject({
        url: `/projects/${w.a.projectId}/integrations`,
        headers: asSession(token),
      });
      expect(body).toEqual({ ...twin.json(), phoneSignIn: true });
    }
  });

  it.each(PLATFORMS)(
    '%s: every role of the project starts a sign-in marked as the phone’s',
    async (platform) => {
      for (const token of [who.super, who.manager, who.client]) {
        const before = (await started()) as number;
        const state = await phoneState(platform, token);
        expect(verifyState(INTERNAL_TOKEN, state, platform, Date.now(), 'mobile')?.projectId).toBe(
          w.a.projectId,
        );
        expect(verifyState(INTERNAL_TOKEN, state, platform)).toBeNull();
        expect(await started()).toBe(before + 1);
      }
      // The web's own state still carries no mark.
      expect(verifyState(INTERNAL_TOKEN, await webState(platform), platform)).not.toBeNull();
    },
  );

  it('is 404 for a client user of another project and 401 with no session, and starts nothing', async () => {
    const before = await started();
    expect((await connectPhone('meta', who.foreignClient)).statusCode).toBe(404);
    expect((await connectPhone('meta', null)).statusCode).toBe(401);
    expect((await complete('meta', null, { code: 'C', state: 'a.b' })).statusCode).toBe(401);
    expect(await started()).toBe(before);
  });

  it('refuses WhatsApp, which is connected on a computer', async () => {
    const res = await connectPhone('whatsapp', who.manager);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.reason).toBe('phone');
  });

  it.each(PLATFORMS)(
    '%s: a good phone state goes to the platform; a refused code stores nothing',
    async (platform) => {
      const state = await phoneState(platform);
      const before = await stored();
      platformCalls = 0;
      const res = await complete(platform, who.manager, { code: 'CODE', state });
      expect(res.statusCode, res.body).toBe(200);
      const body = oauthCompleteResponse.parse(res.json());
      expect(body).toMatchObject({ projectId: w.a.projectId, connected: false });
      expect(body.reason).not.toBe('denied');
      expect(platformCalls).toBeGreaterThan(0);
      expect(await stored()).toEqual(before);
    },
  );

  it.each(PLATFORMS)(
    '%s: a phone state on the web route and a web state on the phone route are refused',
    async (platform) => {
      const mobile = await phoneState(platform);
      await expectDenied(() =>
        web(on, `/oauth/${platform}/complete`, who.manager, { code: 'CODE', state: mobile }),
      );
      const site = await webState(platform);
      await expectDenied(() => complete(platform, who.manager, { code: 'CODE', state: site }));
    },
  );

  it.each(PLATFORMS)(
    '%s: an expired, changed or another person’s state is refused',
    async (platform) => {
      const claim = { projectId: w.a.projectId, userId: ids.manager, platform };
      const expired = signState(INTERNAL_TOKEN, claim, Date.now() - STATE_TTL_MS - 1000, 'mobile');
      await expectDenied(() => complete(platform, who.manager, { code: 'CODE', state: expired }));
      const good = await phoneState(platform);
      const [payload, sig] = good.split('.') as [string, string];
      const claimed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as object;
      // The mark taken off, and another project written in, each under the old signature.
      for (const forged of [
        { ...claimed, c: undefined },
        { ...claimed, p: w.b.projectId },
      ]) {
        const state = `${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}`;
        await expectDenied(() => complete(platform, who.manager, { code: 'CODE', state }));
        await expectDenied(() =>
          web(on, `/oauth/${platform}/complete`, who.manager, { code: 'CODE', state }),
        );
      }
      // Started by the manager, finished by the super admin.
      await expectDenied(() => complete(platform, who.super, { code: 'CODE', state: good }));
      // A client user of another project holding it.
      await expectDenied(() =>
        complete(platform, who.foreignClient, { code: 'CODE', state: good }),
      );
      await expectDenied(() => complete(platform, who.manager, { code: 'CODE' }));
    },
  );

  it.each(PLATFORMS)('a state of %s does not finish any other platform', async (platform) => {
    const state = await phoneState(platform);
    for (const other of PLATFORMS.filter((p) => p !== platform)) {
      await expectDenied(() => complete(other, who.manager, { code: 'CODE', state }));
    }
  });

  it.each(PLATFORMS)(
    '%s: a person whose access to the project ended after the start cannot finish',
    async (platform) => {
      const person = await seedUser({ role: 'client', projectId: w.a.projectId });
      const { token } = await signIn(on, mail, person.email);
      const state = await phoneState(platform, token);
      // Still a client user, but of another project: the session goes on.
      await raw.query('update project_members set project_id = $1 where user_id = $2', [
        w.b.projectId,
        person.id,
      ]);
      await expectDenied(() => complete(platform, token, { code: 'CODE', state }));
    },
  );

  it('a session that ended after the start cannot finish', async () => {
    const person = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(on, mail, person.email);
    const state = await phoneState('meta', token);
    const out = await phone(on, '/auth/logout', token, {});
    expect(out.statusCode, out.body).toBeLessThan(300);
    const before = await stored();
    platformCalls = 0;
    expect((await complete('meta', token, { code: 'CODE', state })).statusCode).toBe(401);
    expect(platformCalls).toBe(0);
    expect(await stored()).toEqual(before);
  });

  it('a good sign-in is stored for the project of the state alone; a used code stores nothing; neither is logged', async () => {
    // Everything a request logs goes through `req.log`: a recorder in its place, on an app of its own.
    const lines: string[] = [];
    const note = (...line: unknown[]) => void lines.push(JSON.stringify(line));
    const heard = await buildApp(env(true));
    heard.addHook('onRequest', async (req) => {
      for (const level of ['info', 'warn', 'error', 'debug'] as const) req.log[level] = note;
    });
    await heard.ready();
    const codes = new Set(['CODE-ONCE-1234']);
    setGoogleFetch(async (url, init) => {
      if (url.includes('/userinfo')) return Response.json({ email: 'ads@example.com' });
      const code = new URLSearchParams(String(init.body)).get('code') ?? '';
      if (!codes.delete(code)) return refuse();
      return Response.json({ refresh_token: 'refresh', access_token: 'access', expires_in: 3600 });
    });
    const tokensOf = async (projectId: string) =>
      (
        await raw.query<{ n: number }>(
          'select count(*)::int as n from integration_tokens where project_id = $1',
          [projectId],
        )
      ).rows[0]?.n as number;
    try {
      const other = await tokensOf(w.b.projectId);
      const state = await phoneState('google');
      const body = { code: 'CODE-ONCE-1234', state };
      const done = await complete('google', who.manager, body, heard);
      expect(done.json()).toEqual({ projectId: w.a.projectId, connected: true, reason: null });
      expect(await tokensOf(w.a.projectId)).toBeGreaterThan(0);
      expect(await tokensOf(w.b.projectId)).toBe(other);
      const after = await stored();
      const again = await complete('google', who.manager, body, heard);
      expect(again.json()).toMatchObject({ connected: false, reason: 'code_expired' });
      expect(await stored()).toEqual(after);
      const written = `${lines.join('')}${JSON.stringify(
        (await raw.query('select * from audit_log where project_id = $1', [w.a.projectId])).rows,
      )}`;
      expect(lines.join('')).toContain('google connect failed'); // the recorder was listening
      expect(written).not.toContain('CODE-ONCE-1234');
      expect(written).not.toContain(state);
    } finally {
      await heard.close();
      await raw.query(`delete from integrations where platform = 'google' and project_id = $1`, [
        w.a.projectId,
      ]);
    }
  });

  it('a cancelled sign-in is `denied` for its project and stores nothing', async () => {
    const state = await phoneState('meta');
    const before = await stored();
    platformCalls = 0;
    const res = await complete('meta', who.manager, { error: 'access_denied', state });
    expect(res.json()).toEqual({ projectId: w.a.projectId, connected: false, reason: 'denied' });
    expect(platformCalls).toBe(0);
    expect(await stored()).toEqual(before);
  });

  it('refuses an unknown platform', async () => {
    const res = await phone(on, '/oauth/youtube/complete', who.manager, {
      code: 'C',
      state: 'a.b',
    });
    expect(res.statusCode).toBe(422);
  });

  it('counts the same tries as the web: after 20 both are refused', async () => {
    const state = await webState('meta');
    for (let i = 0; i < 20; i += 1) await web(on, '/oauth/meta/complete', who.manager, { state });
    expect((await complete('meta', who.manager, { code: 'C', state })).statusCode).toBe(429);
  });
});
