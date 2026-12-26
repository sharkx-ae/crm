import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedWorld, type World } from '../../../tests/helpers/db.ts';
import {
  asSession,
  buildTestApp,
  freshIp,
  internal,
  lastCode,
  lastLinkToken,
  type Mail,
  PASSWORD,
  post,
  seedUser,
  signIn,
  signInSuperAdmin,
} from '../../../tests/helpers/http.ts';
import { errorBody } from '../../contracts/index.ts';
import { getPool } from '../../db/index.ts';
import { setEmailTransport } from '../../lib/email/index.ts';
import { withSystem, withTenant } from '../../lib/tenant/index.ts';
import { auditLog } from '../audit/schema.ts';
import { leads } from '../leads/schema.ts';
import { notifications } from '../notifications/schema.ts';
import { tasks } from '../tasks/schema.ts';
import { waConversationStars, waConversations, waMessages } from '../whatsapp/schema.ts';
import { authTokens, users } from './schema.ts';
import { INVITE_TTL_MS, lockInvite } from './tokens.ts';
import { acceptInvite, inviteUserTx } from './users.ts';

let app: FastifyInstance;
let mail: Mail;
let w: World;
let superToken: string;
let superId: string;
let managerToken: string;
let clientAToken: string;
const NEW_PASSWORD = 'Brand-new-pass-77';

beforeAll(async () => {
  ({ app, mail } = await buildTestApp());
  w = await seedWorld();
  const sa = await signInSuperAdmin(app, mail);
  superToken = sa.token;
  superId = sa.id;
  const manager = await seedUser({ role: 'manager' });
  managerToken = (await signIn(app, mail, manager.email)).token;
  const clientA = await seedUser({ role: 'client', projectId: w.a.projectId });
  clientAToken = (await signIn(app, mail, clientA.email)).token;
});
afterAll(async () => {
  await app.close();
  setEmailTransport(undefined);
  await getPool().end();
});

let n = 0;
const newEmail = () => `invitee-${Date.now()}-${n++}@test.local`;
const invite = (token: string, body: unknown) => post(app, '/users/invite', body, asSession(token));
const inviteManager = (token: string, email = newEmail()) =>
  invite(token, { kind: 'manager', email, name: 'New Manager' });
const inviteClient = (token: string, projectId: string, email = newEmail()) =>
  invite(token, { kind: 'client', email, name: 'New Client', projectId });
const accept = (token: string, password = NEW_PASSWORD) =>
  post(app, '/auth/invite/accept', { token, password }, internal({ 'x-client-ip': freshIp() }));
const status = (token: string, id: string, to: 'active' | 'disabled') =>
  post(app, `/users/${id}/status`, { status: to }, asSession(token));
const auditActions = async (entityId: string) =>
  withTenant({ userId: superId, role: 'super_admin' }, async (tx) =>
    (await tx.select().from(auditLog).where(eq(auditLog.entityId, entityId))).map((r) => r),
  );
const userRow = (id: string) =>
  withSystem(null, async (tx) => (await tx.select().from(users).where(eq(users.id, id)))[0]);

describe('invite → accept → code → signed in', () => {
  it('a super admin invites a manager who sets a password, passes the code and signs in', async () => {
    const email = newEmail();
    const res = await inviteManager(superToken, email);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      email,
      role: 'manager',
      status: 'invited',
      projectId: null,
    });
    expect(res.body).not.toMatch(/token|pw_?hash/i);

    const token = lastLinkToken(mail, 'invite', email);
    const msg = mail.sent.find((m) => m.to === email && m.template === 'invite');
    expect(msg?.text).toContain(`/accept-invite/${token}`);

    const info = await post(app, '/auth/invite/inspect', { token }, internal());
    expect(info.statusCode).toBe(200);
    expect(info.json()).toMatchObject({
      kind: 'manager',
      name: 'New Manager',
      inviterName: 'Super Admin',
      projectName: null,
    });
    expect(info.json().maskedEmail).toMatch(/^i•••@test\.local$/);

    const accepted = await accept(token);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ stage: 'pending_2fa' });
    const verified = await post(
      app,
      '/auth/code/verify',
      { code: lastCode(mail, email) },
      asSession(accepted.json().sessionToken),
    );
    expect(verified.statusCode).toBe(200);
    expect(verified.json().me).toMatchObject({ role: 'manager', projectIds: [], email });

    const [{ id }] = [res.json() as { id: string }];
    expect((await userRow(id))?.status).toBe('active');
    const actions = (await auditActions(id)).map((r) => r.action).sort();
    expect(actions).toEqual(['auth.code_verified', 'user.invite_accepted', 'user.invited']);
    // and the new manager can now sign in again with the password
    expect((await signIn(app, mail, email, NEW_PASSWORD)).me.role).toBe('manager');
  });

  it('a super admin and a manager invite client users, bound to the project by the invite', async () => {
    for (const token of [superToken, managerToken]) {
      const email = newEmail();
      const res = await inviteClient(token, w.a.projectId, email);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        role: 'client',
        status: 'invited',
        projectId: w.a.projectId,
      });
      const link = lastLinkToken(mail, 'invite', email);

      const info = await post(app, '/auth/invite/inspect', { token: link }, internal());
      expect(info.json()).toMatchObject({ kind: 'client' });
      expect(info.json().projectName).toBeTruthy();

      const accepted = await accept(link);
      const verified = await post(
        app,
        '/auth/code/verify',
        { code: lastCode(mail, email) },
        asSession(accepted.json().sessionToken),
      );
      expect(verified.json().me).toMatchObject({ role: 'client', projectIds: [w.a.projectId] });
    }
  });

  it('the invite link works once', async () => {
    const email = newEmail();
    await inviteManager(superToken, email);
    const token = lastLinkToken(mail, 'invite', email);
    expect((await accept(token)).statusCode).toBe(200);
    const again = await accept(token);
    expect(again.statusCode).toBe(404);
    expect(errorBody.parse(again.json()).error.code).toBe('NOT_FOUND');
    expect((await post(app, '/auth/invite/inspect', { token }, internal())).statusCode).toBe(404);
  });

  it('an expired link is 404; one second before expiry still works', async () => {
    const email = newEmail();
    await inviteManager(superToken, email);
    const token = lastLinkToken(mail, 'invite', email);
    const issued = await withSystem(null, async (tx) => {
      const { authTokens } = await import('./schema.ts');
      const u = (await tx.select().from(users).where(eq(users.email, email)))[0];
      return (
        await tx
          .select()
          .from(authTokens)
          .where(eq(authTokens.userId, u?.id ?? ''))
      )[0];
    });
    const expiresAt = issued?.expiresAt.getTime() ?? 0;
    expect(Math.abs(expiresAt - (issued?.createdAt.getTime() ?? 0) - INVITE_TTL_MS)).toBeLessThan(
      2000,
    );
    await expect(
      acceptInvite({ token, password: NEW_PASSWORD }, new Date(expiresAt)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      acceptInvite({ token, password: NEW_PASSWORD }, new Date(expiresAt - 1000)),
    ).resolves.toMatchObject({ stage: 'pending_2fa' });
  });

  it('a forged token is 404 and a weak password is 422 without consuming the invite', async () => {
    expect((await accept('A'.repeat(43))).statusCode).toBe(404);
    const email = newEmail();
    await inviteManager(superToken, email);
    const token = lastLinkToken(mail, 'invite', email);
    for (const weak of ['short1', 'allletterslongenough', '1234567890123']) {
      const res = await accept(token, weak);
      expect(res.statusCode).toBe(422);
      expect(res.body).not.toContain(weak);
    }
    expect((await accept(token)).statusCode).toBe(200);
  });

  it('inviting an email that is still invited, with the same role and project, reissues the link', async () => {
    const email = newEmail();
    await inviteClient(superToken, w.a.projectId, email);
    const first = lastLinkToken(mail, 'invite', email);
    const res = await inviteClient(managerToken, w.a.projectId, email);
    expect(res.statusCode).toBe(200);
    const second = lastLinkToken(mail, 'invite', email);
    expect(second).not.toBe(first);
    expect((await accept(first)).statusCode).toBe(404);
    expect((await accept(second)).statusCode).toBe(200);
    const id = (res.json() as { id: string }).id;
    const invited = (await auditActions(id)).filter((r) => r.action === 'user.invited');
    expect(invited.map((r) => (r.meta as { reissued: boolean }).reissued).sort()).toEqual([
      false,
      true,
    ]);
  });
});

describe('resending an invite', () => {
  const resend = (token: string, id: string) =>
    post(app, `/users/${id}/invite`, {}, asSession(token));
  const idOf = (res: { json: () => unknown }) => (res.json() as { id: string }).id;
  const expiresIn = (at: string | null) => new Date(at ?? 0).getTime() - Date.now();

  it('a manager resends a client user invite: fresh 72 h link, the old one stops, one reissued audit row', async () => {
    const email = newEmail();
    const id = idOf(await inviteClient(superToken, w.a.projectId, email));
    const first = lastLinkToken(mail, 'invite', email);
    const res = await resend(managerToken, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, status: 'invited', projectId: w.a.projectId });
    expect(Math.abs(expiresIn(res.json().inviteExpiresAt) - INVITE_TTL_MS)).toBeLessThan(60_000);
    expect(res.body).not.toMatch(/token|pw_?hash/i);

    const second = lastLinkToken(mail, 'invite', email);
    expect(second).not.toBe(first);
    expect((await accept(first)).statusCode).toBe(404);
    expect((await accept(second)).statusCode).toBe(200);
    const rows = (await auditActions(id)).filter((r) => r.action === 'user.invited');
    const reissued = rows.filter((r) => (r.meta as { reissued: boolean }).reissued);
    expect(reissued).toHaveLength(1);
    expect(reissued[0]).toMatchObject({
      projectId: w.a.projectId,
      meta: { role: 'client', projectId: w.a.projectId, reissued: true },
    });
    expect(JSON.stringify(rows)).not.toContain(email);
  });

  it('works after the link has expired, and the list says when it did', async () => {
    const email = newEmail();
    const id = idOf(await inviteClient(superToken, w.a.projectId, email));
    const past = new Date(Date.now() - 60_000);
    await withSystem(null, (tx) =>
      tx.update(authTokens).set({ expiresAt: past }).where(eq(authTokens.userId, id)),
    );
    const row = async () =>
      (
        (
          await app.inject({
            method: 'GET',
            url: `/users?kind=client&projectId=${w.a.projectId}`,
            headers: asSession(managerToken),
          })
        ).json().users as { id: string; status: string; inviteExpiresAt: string | null }[]
      ).filter((u) => u.id === id);
    expect(await row()).toMatchObject([{ status: 'invited', inviteExpiresAt: past.toISOString() }]);
    expect((await accept(lastLinkToken(mail, 'invite', email))).statusCode).toBe(404);

    expect((await resend(managerToken, id)).statusCode).toBe(200);
    const after = await row(); // one row: a used link never adds a second
    expect(after).toHaveLength(1);
    expect(expiresIn(after[0]?.inviteExpiresAt ?? null)).toBeGreaterThan(INVITE_TTL_MS - 60_000);
    expect((await accept(lastLinkToken(mail, 'invite', email))).statusCode).toBe(200);
    expect(await row()).toMatchObject([{ status: 'active', inviteExpiresAt: null }]);
  });

  it('only a super admin resends a manager invite; for a manager that id looks missing', async () => {
    const email = newEmail();
    const id = idOf(await inviteManager(superToken, email));
    const sent = mail.sent.length;
    expect((await resend(managerToken, id)).statusCode).toBe(404);
    expect((await resend(clientAToken, id)).statusCode).toBe(403);
    expect(mail.sent.length).toBe(sent);
    const res = await resend(superToken, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: 'manager', projectId: null });
    expect((await accept(lastLinkToken(mail, 'invite', email))).statusCode).toBe(200);
  });

  it('a client user cannot resend (403) and an unknown id is 404', async () => {
    const id = idOf(await inviteClient(superToken, w.a.projectId));
    expect((await resend(clientAToken, id)).statusCode).toBe(403);
    expect((await resend(superToken, '99999999-9999-4999-8999-999999999999')).statusCode).toBe(404);
  });

  it('refuses an active or disabled account and the super admin (409), and sends nothing', async () => {
    const active = await seedUser({ role: 'client', projectId: w.a.projectId });
    const disabled = await seedUser({ role: 'manager', status: 'disabled' });
    const sent = mail.sent.length;
    for (const id of [active.id, disabled.id, superId]) {
      expect((await resend(superToken, id)).statusCode).toBe(409);
    }
    expect(mail.sent.length).toBe(sent);
  });

  it('a person enabled again has no open link until the invite is resent', async () => {
    const email = newEmail();
    const id = idOf(await inviteClient(superToken, w.a.projectId, email));
    await status(superToken, id, 'disabled');
    expect((await resend(superToken, id)).statusCode).toBe(409);
    expect((await status(superToken, id, 'active')).json()).toMatchObject({
      status: 'invited',
      inviteExpiresAt: null,
    });
    expect((await resend(superToken, id)).statusCode).toBe(200);
    expect((await accept(lastLinkToken(mail, 'invite', email))).statusCode).toBe(200);
  });

  it('shares the invite limit: the sixth email to one address within the hour is 429', async () => {
    const id = idOf(await inviteClient(superToken, w.a.projectId));
    for (let i = 0; i < 4; i++) expect((await resend(superToken, id)).statusCode).toBe(200);
    expect((await resend(superToken, id)).statusCode).toBe(429);
  });
});

describe('deleting a client user', () => {
  const remove = (token: string, projectId: string, id: string) =>
    app.inject({
      method: 'DELETE',
      url: `/projects/${projectId}/client-users/${id}`,
      headers: asSession(token),
    });

  it('a manager deletes one: signed out at once, gone, audited without personal data; the others stay', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    const other = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, c.email);
    const res = await remove(managerToken, w.a.projectId, c.id);
    expect(res.statusCode).toBe(200);
    expect(await userRow(c.id)).toBeUndefined();
    expect(await userRow(other.id)).toBeDefined();
    expect(
      (await app.inject({ method: 'GET', url: '/me', headers: asSession(token) })).statusCode,
    ).toBe(401);
    const rows = (await auditActions(c.id)).filter((r) => r.action === 'user.deleted');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      projectId: w.a.projectId,
      meta: { role: 'client', status: 'active' },
    });
    expect(JSON.stringify(rows)).not.toContain(c.email);
    expect((await remove(managerToken, w.a.projectId, c.id)).statusCode).toBe(404);
  });

  it('deleting an invited person stops the open link, and the address can be invited again', async () => {
    const email = newEmail();
    const id = ((await inviteClient(superToken, w.a.projectId, email)).json() as { id: string }).id;
    const link = lastLinkToken(mail, 'invite', email);
    expect((await remove(superToken, w.a.projectId, id)).statusCode).toBe(200);
    expect((await accept(link)).statusCode).toBe(404);
    expect((await inviteClient(superToken, w.b.projectId, email)).statusCode).toBe(200);
  });

  it('refuses a person of another client, a manager, the super admin and an unknown id', async () => {
    const m = await seedUser({ role: 'manager' });
    for (const id of [w.clientB, m.id, '99999999-9999-4999-8999-999999999999']) {
      expect((await remove(superToken, w.a.projectId, id)).statusCode).toBe(404);
    }
    expect(await userRow(w.clientB)).toBeDefined();
    expect(await userRow(m.id)).toBeDefined();
    expect((await remove(superToken, w.a.projectId, superId)).statusCode).toBe(409);
  });

  it('a client user cannot delete anyone: 403 in its own project, 404 in another', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    expect((await remove(clientAToken, w.a.projectId, c.id)).statusCode).toBe(403);
    expect((await remove(clientAToken, w.b.projectId, w.clientB)).statusCode).toBe(404);
    expect(await userRow(c.id)).toBeDefined();
  });
});

describe('one person in several projects (R17)', () => {
  const me = async (token: string) =>
    (await app.inject({ method: 'GET', url: '/me', headers: asSession(token) })).json();
  const get = (token: string, url: string) =>
    app.inject({ method: 'GET', url, headers: asSession(token) });
  const listed = async (projectId: string, id: string) =>
    (
      (await get(managerToken, `/users?kind=client&projectId=${projectId}`)).json().users as {
        id: string;
        projectId: string;
        otherProjects: number;
      }[]
    ).find((u) => u.id === id);
  const remove = (projectId: string, id: string) =>
    app.inject({
      method: 'DELETE',
      url: `/projects/${projectId}/client-users/${id}`,
      headers: asSession(managerToken),
    });

  it('an active client of A is added to B at once: same password and session, an access email, one audit row', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, c.email);
    const sent = mail.sent.length;
    const res = await inviteClient(managerToken, w.b.projectId, c.email);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: c.id,
      name: c.name, // the typed name is ignored
      status: 'active',
      projectId: w.b.projectId,
      inviteExpiresAt: null,
    });
    const emails = mail.sent.slice(sent);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: c.email, template: 'project_access' });
    expect(emails[0]?.text).toContain('/login');
    expect(emails[0]?.text).not.toContain('accept-invite');

    // The open session sees both, the first one joined first; a new sign-in says the same.
    expect((await me(token)).projectIds).toEqual([w.a.projectId, w.b.projectId]);
    expect((await signIn(app, mail, c.email)).me.projectIds).toEqual([
      w.a.projectId,
      w.b.projectId,
    ]);
    const options = (await get(token, '/projects/options')).json().options as { id: string }[];
    expect(options.map((o) => o.id).sort()).toEqual([w.a.projectId, w.b.projectId].sort());

    const rows = (await auditActions(c.id)).filter((r) => r.action === 'user.invited');
    expect(rows).toMatchObject([
      { projectId: w.b.projectId, meta: { role: 'client', reissued: false, existing: true } },
    ]);
    expect(await listed(w.a.projectId, c.id)).toMatchObject({ otherProjects: 1 });
    expect(await listed(w.b.projectId, c.id)).toMatchObject({
      projectId: w.b.projectId,
      otherProjects: 1,
    });
    // Already there: refused, and nothing is sent.
    expect((await inviteClient(managerToken, w.b.projectId, c.email)).statusCode).toBe(409);
    expect(
      mail.sent.filter((m) => m.template === 'project_access' && m.to === c.email),
    ).toHaveLength(1);
  });

  it('with A open nothing of B shows, a lead of B under A is 404, and a third project is 404', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    await inviteClient(managerToken, w.b.projectId, c.email);
    const third = (await seedWorld()).a;
    const { token } = await signIn(app, mail, c.email);
    for (const [p, other] of [
      [w.a, w.b],
      [w.b, w.a],
    ] as const) {
      const page = await get(token, `/leads?projectId=${p.projectId}`);
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain(p.leadId);
      expect(page.body).not.toContain(other.leadId);
      expect((await get(token, `/leads/${p.leadId}?projectId=${p.projectId}`)).statusCode).toBe(
        200,
      );
      expect((await get(token, `/leads/${other.leadId}?projectId=${p.projectId}`)).statusCode).toBe(
        404,
      );
    }
    expect((await get(token, `/leads?projectId=${third.projectId}`)).statusCode).toBe(404);
    expect((await get(token, `/projects/${third.projectId}`)).statusCode).toBe(404);
  });

  it('chats, reports and the bell of A never show B, and a chat of B under A is 404', async () => {
    const x = await seedWorld();
    const c = await seedUser({ role: 'client', projectId: x.a.projectId });
    await inviteClient(managerToken, x.b.projectId, c.email);
    const { token } = await signIn(app, mail, c.email);
    // Different amounts in each project, so a mix cannot look right by accident: A has 1 bell and 1 lead, B has 2 of each.
    const text = (p: { projectId: string }) => `hello from ${p.projectId}`;
    for (const [p, bells] of [
      [x.a, 1],
      [x.b, 2],
    ] as const) {
      await withSystem(p.projectId, async (tx) => {
        const at = new Date();
        await tx
          .update(waConversations)
          .set({ lastMessageAt: at, lastInboundAt: at })
          .where(eq(waConversations.id, p.conversationId));
        await tx
          .update(waMessages)
          .set({ type: 'text', text: text(p) })
          .where(eq(waMessages.conversationId, p.conversationId));
        for (let i = 0; i < bells; i++) {
          await tx
            .insert(notifications)
            .values({ projectId: p.projectId, userId: c.id, kind: 'new_lead', refId: p.leadId });
        }
        if (p === x.b) {
          await tx
            .insert(leads)
            .values({ projectId: p.projectId, contactId: p.contactId, source: 'website' });
        }
      });
    }

    for (const [p, other, n] of [
      [x.a, x.b, 1],
      [x.b, x.a, 2],
    ] as const) {
      const inbox = `/projects/${p.projectId}/inbox`;
      const chats = await get(token, `${inbox}/chats`);
      expect(chats.json().chats.map((ch: { conversationId: string }) => ch.conversationId)).toEqual(
        [p.conversationId],
      );
      expect(chats.body).not.toContain(text(other));
      expect((await get(token, `${inbox}/summary`)).json()).toMatchObject({ totalChats: 1 });
      const thread = await get(token, `${inbox}/chats/${p.conversationId}/messages`);
      expect(thread.statusCode).toBe(200);
      expect(thread.body).toContain(text(p));
      const crossed = `${inbox}/chats/${other.conversationId}`;
      expect((await get(token, `${crossed}/messages`)).statusCode).toBe(404);
      expect(
        (await post(app, `${crossed}/star`, { starred: true }, asSession(token))).statusCode,
      ).toBe(404);

      const overview = await get(token, `/reports/overview?projectId=${p.projectId}`);
      expect(overview.json().recent).toHaveLength(n);
      expect(overview.json().kpis.waiting).toBe(n);
      expect(overview.body).not.toContain(other.leadId);
      const report = await get(token, `/reports/breakdown?projectId=${p.projectId}`);
      expect(report.json().totals.leads).toBe(n);

      const bell = (await get(token, `/notifications?projectId=${p.projectId}`)).json();
      expect(bell.unread).toBe(n);
      expect(new Set(bell.items.map((i: { projectId: string }) => i.projectId))).toEqual(
        new Set([p.projectId]),
      );
    }
    // Reading the bell of A leaves B's unread.
    await post(app, '/notifications/read', { projectId: x.a.projectId }, asSession(token));
    const left = await get(token, `/notifications?projectId=${x.b.projectId}`);
    expect(left.json().unread).toBe(2);
  });

  it('Disable covers every project, and the audit row is on the project it was done from', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    await inviteClient(managerToken, w.b.projectId, c.email);
    const { token } = await signIn(app, mail, c.email);
    const set = (to: 'active' | 'disabled', projectId: string) =>
      post(app, `/users/${c.id}/status`, { status: to, projectId }, asSession(managerToken));
    const third = (await seedWorld()).a.projectId;
    expect((await set('disabled', third)).statusCode).toBe(404); // not in that project
    const res = await set('disabled', w.a.projectId);
    expect(res.json()).toMatchObject({ status: 'disabled', projectId: w.a.projectId });
    expect((await get(token, '/me')).statusCode).toBe(401);
    expect((await set('active', w.b.projectId)).statusCode).toBe(200);
    const rows = (await auditActions(c.id)).filter((r) => r.action === 'user.status_changed');
    expect(rows.map((r) => [(r.meta as { to: string }).to, r.projectId]).sort()).toEqual([
      ['active', w.b.projectId],
      ['disabled', w.a.projectId],
    ]);
  });

  it('someone still invited to A is added to B with a fresh link that opens both', async () => {
    const email = newEmail();
    await inviteClient(superToken, w.a.projectId, email);
    const first = lastLinkToken(mail, 'invite', email);
    const res = await inviteClient(managerToken, w.b.projectId, email);
    expect(res.json()).toMatchObject({ status: 'invited', projectId: w.b.projectId });
    const second = lastLinkToken(mail, 'invite', email);
    // The screen agrees with the email: the project added last and who added it.
    const info = await post(app, '/auth/invite/inspect', { token: second }, internal());
    const emailed = [...mail.sent].reverse().find((m) => m.to === email && m.template === 'invite');
    expect(info.json().inviterName).toBe('Test User'); // the manager, not the super admin who invited to A
    expect(emailed?.text).toContain(
      `Test User invited you to YAN CRM for ${info.json().projectName}`,
    );
    expect((await accept(first)).statusCode).toBe(404);
    const accepted = await accept(second);
    const verified = await post(
      app,
      '/auth/code/verify',
      { code: lastCode(mail, email) },
      asSession(accepted.json().sessionToken),
    );
    expect(verified.json().me.projectIds).toEqual([w.a.projectId, w.b.projectId]);
  });

  it('a disabled client, a manager and the super admin are refused, and nobody joins', async () => {
    const disabled = await seedUser({
      role: 'client',
      status: 'disabled',
      projectId: w.a.projectId,
    });
    const manager = await seedUser({ role: 'manager' });
    const sent = mail.sent.length;
    for (const email of [disabled.email, manager.email, 'super-admin@test.local']) {
      expect((await inviteClient(superToken, w.b.projectId, email)).statusCode).toBe(409);
    }
    expect(mail.sent.length).toBe(sent);
    expect(await listed(w.b.projectId, disabled.id)).toBeUndefined();
  });

  it('removed from A: B and the session stay, and only their work in A is unassigned', async () => {
    const x = await seedWorld();
    const c = await seedUser({ role: 'client', projectId: x.a.projectId });
    await inviteClient(managerToken, x.b.projectId, c.email);
    const { token } = await signIn(app, mail, c.email);
    for (const p of [x.a, x.b]) {
      await withSystem(p.projectId, async (tx) => {
        await tx.update(leads).set({ ownerId: c.id }).where(eq(leads.id, p.leadId));
        await tx.update(tasks).set({ assigneeId: c.id }).where(eq(tasks.leadId, p.leadId));
        await tx
          .insert(notifications)
          .values({ projectId: p.projectId, userId: c.id, kind: 'new_lead', refId: p.leadId });
        await tx
          .insert(waConversationStars)
          .values({ projectId: p.projectId, conversationId: p.conversationId, userId: c.id });
      });
    }
    const work = (p: { projectId: string; leadId: string }) =>
      withSystem(p.projectId, async (tx) => ({
        owner: (await tx.select().from(leads).where(eq(leads.id, p.leadId)))[0]?.ownerId,
        assignee: (await tx.select().from(tasks).where(eq(tasks.leadId, p.leadId)))[0]?.assigneeId,
        bells: (await tx.select().from(notifications).where(eq(notifications.userId, c.id))).length,
        stars: (
          await tx.select().from(waConversationStars).where(eq(waConversationStars.userId, c.id))
        ).length,
      }));

    expect((await remove(x.a.projectId, c.id)).statusCode).toBe(200);
    expect((await me(token)).projectIds).toEqual([x.b.projectId]);
    expect((await get(token, `/leads?projectId=${x.a.projectId}`)).statusCode).toBe(404);
    expect(await work(x.a)).toEqual({ owner: null, assignee: null, bells: 0, stars: 0 });
    expect(await work(x.b)).toEqual({ owner: c.id, assignee: c.id, bells: 1, stars: 1 });
    const actions = (await auditActions(c.id)).map((r) => r.action);
    expect(actions).toContain('user.removed_from_project');
    expect(actions).not.toContain('user.deleted');
    expect((await remove(x.a.projectId, c.id)).statusCode).toBe(404);

    // The last project: the account goes, as before.
    expect((await remove(x.b.projectId, c.id)).statusCode).toBe(200);
    expect(await userRow(c.id)).toBeUndefined();
  });

  it('two removals at once never leave an account without a project', async () => {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    await inviteClient(managerToken, w.b.projectId, c.email);
    const res = await Promise.all([remove(w.a.projectId, c.id), remove(w.b.projectId, c.id)]);
    expect(res.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(await userRow(c.id)).toBeUndefined();
  });
});

describe('an invite accepted at the same moment', () => {
  /** Someone who holds the open link, as accepting does, then finishes as `end` says while `rival` waits. */
  const race = async (
    id: string,
    rival: () => ReturnType<typeof accept>,
    end: { status: 'active' | 'disabled' },
  ) => {
    let pending: Promise<Awaited<ReturnType<typeof accept>>> | undefined;
    await withSystem(null, async (tx) => {
      if (end.status === 'disabled') await lockInvite(tx, id);
      else await tx.select().from(authTokens).where(eq(authTokens.userId, id)).for('update');
      pending = Promise.resolve(rival()); // starts the request now
      await new Promise((r) => setTimeout(r, 400)); // long enough for the rival to reach the lock
      await tx.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.userId, id));
      await tx.update(users).set({ status: end.status }).where(eq(users.id, id));
    });
    if (!pending) throw new Error('no rival');
    return pending;
  };
  const openLinks = (id: string) =>
    withSystem(null, async (tx) =>
      (await tx.select().from(authTokens).where(eq(authTokens.userId, id))).filter(
        (t) => !t.usedAt,
      ),
    );

  it.each(['active', 'disabled'] as const)(
    'a resend that loses to %s is 409, sends nothing and leaves no open link',
    async (to) => {
      const email = newEmail();
      const { id } = (await inviteClient(managerToken, w.a.projectId, email)).json();
      const sent = mail.sent.length;
      const res = await race(
        id,
        () => post(app, `/users/${id}/invite`, undefined, asSession(managerToken)),
        { status: to },
      );
      expect(res.statusCode).toBe(409);
      expect(mail.sent).toHaveLength(sent);
      expect(await openLinks(id)).toHaveLength(0);
    },
  );

  it('a delete waits for the accept and then deletes, with no deadlock', async () => {
    const { id } = (await inviteClient(managerToken, w.a.projectId)).json();
    const res = await race(
      id,
      () =>
        app.inject({
          method: 'DELETE',
          url: `/projects/${w.a.projectId}/client-users/${id}`,
          headers: asSession(managerToken),
        }),
      { status: 'active' },
    );
    expect(res.statusCode).toBe(200);
    expect(await userRow(id)).toBeUndefined();
  });
});

describe('who may invite', () => {
  it('a manager cannot invite a manager (403)', async () => {
    const res = await inviteManager(managerToken);
    expect(res.statusCode).toBe(403);
    expect(errorBody.parse(res.json()).error.code).toBe('FORBIDDEN');
  });

  it('a client user cannot invite anyone: 403 in its own project, 404 for another client project', async () => {
    expect((await inviteClient(clientAToken, w.a.projectId)).statusCode).toBe(403);
    expect((await inviteClient(clientAToken, w.b.projectId)).statusCode).toBe(404);
    expect((await inviteManager(clientAToken)).statusCode).toBe(403);
  });

  it('a pending session cannot invite', async () => {
    const u = await seedUser();
    const login = await post(
      app,
      '/auth/login',
      { email: u.email, password: u.password },
      internal({ 'x-client-ip': freshIp() }),
    );
    const res = await inviteManager(login.json().sessionToken);
    expect(res.statusCode).toBe(401);
    expect(errorBody.parse(res.json()).error.details).toEqual({ stage: 'pending_2fa' });
  });

  it('inviting into a project that does not exist is 404', async () => {
    const res = await inviteClient(superToken, '99999999-9999-4999-8999-999999999999');
    expect(res.statusCode).toBe(404);
  });

  it('an email that already has an account is refused with 409', async () => {
    const active = await seedUser();
    const disabled = await seedUser({ status: 'disabled' });
    for (const email of [active.email, disabled.email]) {
      const res = await inviteManager(superToken, email);
      expect(res.statusCode).toBe(409);
      expect(errorBody.parse(res.json()).error.code).toBe('CONFLICT');
    }
    // another role for an open invite is also refused: the role is fixed by the invite
    const email = newEmail();
    await inviteManager(superToken, email);
    expect((await inviteClient(superToken, w.a.projectId, email)).statusCode).toBe(409);
    const clientEmail = newEmail();
    await inviteClient(superToken, w.a.projectId, clientEmail);
    expect((await inviteManager(superToken, clientEmail)).statusCode).toBe(409);
  });

  it('a bad body is 422', async () => {
    expect(
      (await invite(superToken, { kind: 'client', email: newEmail(), name: 'x' })).statusCode,
    ).toBe(422);
    expect(
      (await invite(superToken, { kind: 'boss', email: newEmail(), name: 'x' })).statusCode,
    ).toBe(422);
  });

  it('a role is never settable from the request', async () => {
    const email = newEmail();
    const res = await invite(superToken, {
      kind: 'manager',
      role: 'super_admin',
      email,
      name: 'Sneaky',
    });
    expect(res.json().role).toBe('manager');
  });
});

describe('inviteUserTx (for F2b createProject)', () => {
  it('sends nothing when the caller transaction rolls back, and sends after commit through deliver()', async () => {
    const session = {
      userId: superId,
      role: 'super_admin' as const,
      projectIds: [],
      locale: 'en' as const,
      stage: 'active' as const,
      sessionId: '44444444-4444-4444-8444-444444444444',
      name: 'Super Admin',
      email: 'super-admin@test.local',
    };
    const before = mail.sent.length;
    const rolledBackEmail = newEmail();
    await withSystem(w.a.projectId, async (tx) => {
      await inviteUserTx(
        tx,
        session,
        { kind: 'client', email: rolledBackEmail, name: 'X', projectId: w.a.projectId },
        { appUrl: 'http://localhost:3000' },
      );
      throw new Error('createProject failed');
    }).catch(() => undefined);
    expect(mail.sent.length).toBe(before);
    expect(
      await withSystem(
        null,
        async (tx) =>
          (await tx.select().from(users).where(eq(users.email, rolledBackEmail))).length,
      ),
    ).toBe(0);

    const email = newEmail();
    const { user, deliver } = await withSystem(w.a.projectId, (tx) =>
      inviteUserTx(
        tx,
        session,
        { kind: 'client', email, name: 'Y', projectId: w.a.projectId },
        { appUrl: 'http://localhost:3000' },
      ),
    );
    expect(mail.sent.length).toBe(before);
    await deliver();
    expect(mail.sent.length).toBe(before + 1);
    expect(user).toMatchObject({ email, role: 'client', status: 'invited' });
  });

  it('refuses a caller who may not invite', async () => {
    const session = {
      userId: w.manager,
      role: 'manager' as const,
      projectIds: [],
      locale: 'en' as const,
      stage: 'active' as const,
      sessionId: '44444444-4444-4444-8444-444444444444',
      name: 'M',
      email: 'm@test.local',
    };
    await withSystem(null, async (tx) => {
      await expect(
        inviteUserTx(
          tx,
          session,
          { kind: 'manager', email: newEmail(), name: 'No' },
          { appUrl: 'http://localhost:3000' },
        ),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
  });
});

describe('disabling and enabling', () => {
  async function activeClient() {
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    const { token } = await signIn(app, mail, c.email);
    return { c, token };
  }

  it('a manager disables a client user and the next request is refused at once; audited once', async () => {
    const { c, token } = await activeClient();
    expect(
      (await app.inject({ method: 'GET', url: '/me', headers: asSession(token) })).statusCode,
    ).toBe(200);
    const res = await status(managerToken, c.id, 'disabled');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'disabled', projectId: w.a.projectId });
    expect(
      (await app.inject({ method: 'GET', url: '/me', headers: asSession(token) })).statusCode,
    ).toBe(401);
    // and they cannot sign in again
    expect(
      (
        await post(
          app,
          '/auth/login',
          { email: c.email, password: c.password },
          internal({ 'x-client-ip': freshIp() }),
        )
      ).statusCode,
    ).toBe(401);
    const rows = (await auditActions(c.id)).filter((r) => r.action === 'user.status_changed');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      projectId: w.a.projectId,
      meta: { from: 'active', to: 'disabled' },
    });
  });

  it('disabling revokes every session and a live invite', async () => {
    const email = newEmail();
    const invited = await inviteClient(superToken, w.a.projectId, email);
    const link = lastLinkToken(mail, 'invite', email);
    await status(superToken, (invited.json() as { id: string }).id, 'disabled');
    expect((await accept(link)).statusCode).toBe(404);
  });

  it('enabling returns the person to active, or to invited when they never set a password', async () => {
    const { c } = await activeClient();
    await status(superToken, c.id, 'disabled');
    expect((await status(superToken, c.id, 'active')).json().status).toBe('active');
    expect((await signIn(app, mail, c.email)).me.userId).toBe(c.id);

    const email = newEmail();
    const invited = (await inviteClient(superToken, w.a.projectId, email)).json() as { id: string };
    await status(superToken, invited.id, 'disabled');
    expect((await status(superToken, invited.id, 'active')).json().status).toBe('invited');
    // re-inviting sends a fresh link
    expect((await inviteClient(superToken, w.a.projectId, email)).statusCode).toBe(200);
    expect((await accept(lastLinkToken(mail, 'invite', email))).statusCode).toBe(200);
  });

  it('a manager disabling another manager looks like a missing user (404); nobody disables themselves or the super admin (409)', async () => {
    const other = await seedUser({ role: 'manager' });
    expect((await status(managerToken, other.id, 'disabled')).statusCode).toBe(404);
    expect((await status(superToken, superId, 'disabled')).statusCode).toBe(409);
    expect((await status(superToken, other.id, 'disabled')).statusCode).toBe(200);
  });

  it('a client user cannot change anyone (403), a missing user is 404, a no-op transition is 409', async () => {
    const { c } = await activeClient();
    expect((await status(clientAToken, c.id, 'disabled')).statusCode).toBe(403);
    expect(
      (await status(superToken, '99999999-9999-4999-8999-999999999999', 'disabled')).statusCode,
    ).toBe(404);
    expect((await status(superToken, c.id, 'active')).statusCode).toBe(409);
    await status(superToken, c.id, 'disabled');
    expect((await status(superToken, c.id, 'disabled')).statusCode).toBe(409);
  });
});

describe('listing', () => {
  it('a super admin lists managers; a manager cannot', async () => {
    const m = await seedUser({ role: 'manager' });
    const ok = await app.inject({
      method: 'GET',
      url: '/users?kind=manager',
      headers: asSession(superToken),
    });
    expect(ok.statusCode).toBe(200);
    const list = ok.json().users as { id: string; role: string }[];
    expect(list.map((u) => u.id)).toContain(m.id);
    expect(list.every((u) => u.role === 'manager')).toBe(true);
    expect(ok.body).not.toMatch(/pw_?hash|scrypt/i);
    const denied = await app.inject({
      method: 'GET',
      url: '/users?kind=manager',
      headers: asSession(managerToken),
    });
    expect(denied.statusCode).toBe(403);
  });

  it('staff list the client users of one project, and only that project', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/users?kind=client&projectId=${w.a.projectId}`,
      headers: asSession(managerToken),
    });
    expect(res.statusCode).toBe(200);
    const list = res.json().users as { projectId: string; role: string; id: string }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((u) => u.projectId === w.a.projectId && u.role === 'client')).toBe(true);
    expect(list.map((u) => u.id)).not.toContain(w.clientB);
  });

  it('a client user cannot list: 403 for its own project, 404 for another', async () => {
    const own = await app.inject({
      method: 'GET',
      url: `/users?kind=client&projectId=${w.a.projectId}`,
      headers: asSession(clientAToken),
    });
    const other = await app.inject({
      method: 'GET',
      url: `/users?kind=client&projectId=${w.b.projectId}`,
      headers: asSession(clientAToken),
    });
    expect(own.statusCode).toBe(403);
    expect(other.statusCode).toBe(404);
  });

  it('a bad query is 422 and no session is 401', async () => {
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/users?kind=client',
          headers: asSession(superToken),
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (await app.inject({ method: 'GET', url: '/users?kind=manager', headers: internal() }))
        .statusCode,
    ).toBe(401);
  });
});

describe('the demo password', () => {
  it('uses the shared test password helper', () => {
    expect(PASSWORD.length).toBeGreaterThanOrEqual(12);
  });
});

describe('deleting a manager', () => {
  const remove = (token: string, id: string) =>
    app.inject({ method: 'DELETE', url: `/users/${id}`, headers: asSession(token) });

  it('a super admin deletes a manager for good: the account is gone and one audit row is written', async () => {
    const m = await seedUser({ role: 'manager' });
    const res = await remove(superToken, m.id);
    expect(res.statusCode).toBe(200);
    expect(await userRow(m.id)).toBeUndefined();
    expect((await auditActions(m.id)).filter((r) => r.action === 'user.deleted')).toHaveLength(1);
  });

  it('a manager cannot delete a manager (403) and a client user cannot either', async () => {
    const m = await seedUser({ role: 'manager' });
    expect((await remove(managerToken, m.id)).statusCode).toBe(403);
    expect((await remove(clientAToken, m.id)).statusCode).toBe(403);
    expect(await userRow(m.id)).toBeDefined();
  });

  it('refuses the super admin itself (409), a client user (404) and an unknown id (404)', async () => {
    expect((await remove(superToken, superId)).statusCode).toBe(409);
    const c = await seedUser({ role: 'client', projectId: w.a.projectId });
    expect((await remove(superToken, c.id)).statusCode).toBe(404);
    expect(await userRow(c.id)).toBeDefined();
    expect((await remove(superToken, '00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });
});
