// A tiny stand-in for the api, for the `stubbed` Playwright project (web plan §2.15). It answers the same contract
// as the real api, and every response is parsed with the contract schema before it is sent, so a fixture that
// drifts from the contract fails here instead of passing silently. Nothing in src/ knows it exists.
// Run: node tests/e2e/support/fake-api.ts <port>
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { z } from 'zod';
import { auditPage, auditQuery } from '../../../src/contracts/audit.ts';
import {
  activeSessionResponse,
  inviteRequest,
  listUsersQuery,
  listUsersResponse,
  meResponse,
  okResponse,
  pendingSessionResponse,
  setUserStatusRequest,
  type UserSummary,
  updateMeRequest,
  userSummary,
} from '../../../src/contracts/auth.ts';
import {
  type AutomationRule,
  type AutomationSettings,
  automationRule,
  automationRulesResponse,
  automationSettingsResponse,
  createAutomationRuleRequest,
  patchAutomationRuleRequest,
  saveAutomationSettingsRequest,
} from '../../../src/contracts/automation.ts';
import type { Locale } from '../../../src/contracts/common.ts';
import { contactProfile, contactsPage, contactsQuery } from '../../../src/contracts/contacts.ts';
import {
  type ConversionMappingRow,
  conversionEventsPage,
  conversionMappingParams,
  conversionMappingRow,
  conversionMappingsResponse,
  saveConversionMappingRequest,
} from '../../../src/contracts/conversion.ts';
import {
  inboxChatsPage,
  inboxSummary,
  inboxThreadPage,
  markChatReadResponse,
} from '../../../src/contracts/inbox.ts';
import {
  assignLeadRequest,
  assignLeadResponse,
  deleteLeadRequest,
  leadDetail,
  leadExportRequest,
  leadExportRows,
  leadsPage,
  leadsQuery,
  markLeadRequest,
  markLeadResponse,
  projectScope,
  updateLeadRequest,
  updateLeadResponse,
} from '../../../src/contracts/leads.ts';
import {
  boardResponse,
  moveLeadStageResponse,
  stagesResponse,
} from '../../../src/contracts/pipeline.ts';
import {
  createProjectRequest,
  createProjectResponse,
  projectDetail,
  projectOptionsResponse,
  projectsHomeResponse,
  updateProjectBusinessTypeRequest,
  updateProjectSettingsRequest,
} from '../../../src/contracts/projects.ts';
import {
  type QualificationSettings,
  qualificationResponse,
  saveQualificationRequest,
} from '../../../src/contracts/qualification.ts';
import {
  overviewResponse,
  reportsBreakdown,
  reportsQuery,
} from '../../../src/contracts/reports.ts';
import {
  createTaskRequest,
  type Task,
  task as taskShape,
  tasksResponse,
  updateTaskRequest,
} from '../../../src/contracts/tasks.ts';
import {
  createTicketRequest,
  setTicketStatusRequest,
  type TicketRow,
  ticketDetail,
  ticketsPage,
  ticketsQuery,
} from '../../../src/contracts/tickets.ts';
import {
  type TourState,
  tourProgressInput,
  tourState,
  tourStatesResponse,
} from '../../../src/contracts/tour.ts';
import { FIXTURE, type FixtureLead } from './fixtures.ts';

// Fail loudly at module load if inbox fixtures drift from the contract (invalid UUIDs, etc.).
inboxSummary.parse({
  numbers: FIXTURE.inbox.numbers,
  unreadChats: FIXTURE.inbox.numbers.reduce((n, x) => n + x.unreadChats, 0),
  totalChats: FIXTURE.inbox.chats.length,
  servedAt: '2026-06-15T12:00:00.000Z',
});
inboxChatsPage.parse({ chats: FIXTURE.inbox.chats, nextCursor: null });
inboxThreadPage.parse({
  chat: FIXTURE.inbox.chats[0],
  messages: FIXTURE.inbox.threadNewest,
  nextCursor: 'older-page',
});
inboxThreadPage.parse({
  chat: FIXTURE.inbox.chats[0],
  messages: FIXTURE.inbox.threadOlder,
  nextCursor: null,
});

const port = Number(process.argv[2] ?? 4200);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type User = (typeof FIXTURE.users)[number];
// Signed in for the tour specs and the two-project client (R17) only. Kept off FIXTURE.users so Team and Client users stay the original lists.
const TOUR_USERS: User[] = [
  {
    userId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    email: 'tour-staff@example.test',
    name: 'Tour Staff',
    role: 'manager',
    projectIds: [],
    locale: 'en',
  },
  {
    userId: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
    email: 'tour-client@example.test',
    name: 'Tour Client',
    role: 'client',
    projectIds: [FIXTURE.ids.lumiere],
    locale: 'en',
  },
  {
    userId: 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f7a',
    email: 'client-two@example.test',
    name: 'Two Projects',
    role: 'client',
    projectIds: [FIXTURE.ids.lumiere, FIXTURE.ids.pearl],
    locale: 'en',
  },
  {
    userId: 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f',
    email: 'tour-phone@example.test',
    name: 'Tour Phone',
    role: 'manager',
    projectIds: [],
    locale: 'en',
  },
];
const findUser = (email: unknown) =>
  [...FIXTURE.users, ...TOUR_USERS].find((user) => user.email === email);
/** Existing fixture people are not interrupted. A tour-* account has no row until it saves one. */
const tourRows = new Map<string, TourState[]>();
function toursOf(user: User): TourState[] {
  const stored = tourRows.get(user.userId);
  if (stored) return stored;
  if (user.email.startsWith('tour-')) return [];
  const skipped: TourState[] = [{ tourId: 'welcome', version: 1, status: 'skipped', stepIndex: 0 }];
  tourRows.set(user.userId, skipped);
  return skipped;
}
type FakeTicket = TicketRow & { message: string; changedBy: string | null };
const fakeTickets: FakeTicket[] = [];
const fakeTasks: Task[] = [];
/** Automation settings per client (F12). Defaults match the project columns. */
const automations = new Map<string, AutomationSettings>();
const DEFAULT_AUTOMATION: AutomationSettings = { roundRobin: true, firstReplyMinutes: 15 };
const automationOf = (projectId: string) => automations.get(projectId) ?? DEFAULT_AUTOMATION;
/** Rules per client (F12). The stub never runs them, so runCount stays 0. */
const ruleLists = new Map<string, AutomationRule[]>();
const rulesOf = (projectId: string) => ruleLists.get(projectId) ?? [];
/** One stage per client so a move-stage rule has a real id. The stub does not edit the board. */
const stageLists = new Map<
  string,
  { id: string; name: string; position: number; leadCount: number }[]
>();
const stagesOf = (projectId: string) => {
  const existing = stageLists.get(projectId);
  if (existing) return existing;
  const created = [{ id: randomUUID(), name: 'New', position: 1, leadCount: 0 }];
  stageLists.set(projectId, created);
  return created;
};

/** The stubbed pipeline board (R11): two stages and one lead that a test can move. */
const BOARD_STAGES = [
  { id: '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a01', name: 'New', position: 1 },
  { id: '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a02', name: 'Visit', position: 2 },
] as const;
const boardCards = new Map<
  string,
  {
    id: string;
    name: string;
    campaign: null;
    source: 'whatsapp';
    createdAt: string;
    status: 'new';
    ownerName: null;
  }[]
>([
  [
    BOARD_STAGES[0].id,
    [
      {
        id: '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b01',
        name: 'Layla',
        campaign: null,
        source: 'whatsapp',
        createdAt: '2026-12-01T08:00:00.000Z',
        status: 'new',
        ownerName: null,
      },
    ],
  ],
]);

/** Lead qualification per client: saved by the settings screen, read by the lead drawer and the mark check. */
const DEFAULT_QUALIFICATION: QualificationSettings = {
  mqlDefinition: 'A lead who asked for a consultation.',
  sqlDefinition: 'A lead who booked a visit.',
  reasons: ['Budget', 'Wrong service', 'Duplicate'],
};
const qualifications = new Map<string, QualificationSettings>();
/** Conversion mapping per client (F11b): the defaults until the settings screen saves a row. */
const DEFAULT_MAPPINGS: ConversionMappingRow[] = [
  { status: 'new', metaEvent: 'Lead', googleEvent: null, enabled: true },
  { status: 'mql', metaEvent: 'Marketing qualified', googleEvent: null, enabled: true },
  { status: 'sql', metaEvent: 'Sales qualified', googleEvent: null, enabled: true },
  { status: 'not_qualified', metaEvent: 'Disqualified', googleEvent: null, enabled: false },
];
const mappings = new Map<string, ConversionMappingRow[]>();
const qualificationOf = (projectId: string) =>
  qualifications.get(projectId) ?? DEFAULT_QUALIFICATION;
type Session = { user: User; stage: 'pending_2fa' | 'active'; locale: Locale };
const sessions = new Map<string, Session>();
/** Trusted-device tokens → the email they belong to (spec F1c-remember-device). */
const devices = new Map<string, string>();

// Everyone the Team and Client users screens list: the fixture's managers and client users, then invites.
const people: UserSummary[] = FIXTURE.users
  .filter((u) => u.role !== 'super_admin')
  .map((u) => ({
    id: u.userId,
    name: u.name,
    email: u.email,
    role: u.role,
    status: 'active' as const,
    projectId: u.role === 'client' ? (u.projectIds[0] ?? null) : null,
    createdAt: '2026-11-20T08:00:00.000Z',
    inviteExpiresAt: null,
    otherProjects: 0,
  }));
/** Invited during the run: no password yet (the fake has no accept flow). */
const noPassword = new Set<string>();
const staffOnly = (s: Session, targetRole: 'manager' | 'client') =>
  targetRole === 'manager' ? s.user.role === 'super_admin' : s.user.role !== 'client';

const token = () => randomBytes(32).toString('base64url');
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const me = (s: Session) =>
  meResponse.parse({
    userId: s.user.userId,
    role: s.user.role,
    projectIds: s.user.projectIds,
    locale: s.locale,
    stage: s.stage,
    name: s.user.name,
    email: s.user.email,
  });

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
const ok = <S extends z.ZodType>(res: ServerResponse, schema: S, body: unknown) =>
  send(res, 200, schema.parse(body));
const fail = (
  res: ServerResponse,
  status: number,
  code: string,
  details?: Record<string, unknown>,
) => send(res, status, { error: { code, ...(details ? { details } : {}) } });

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /health') return send(res, 200, { status: 'ok', checks: { db: 'ok' } });
  if (!req.headers['x-internal-token']) return fail(res, 401, 'UNAUTHENTICATED');

  const raw = req.headers['x-session-token'];
  const session = typeof raw === 'string' ? sessions.get(raw) : undefined;

  if (route === 'POST /auth/login') {
    const body = await readJson(req);
    const user = findUser(body.email);
    if (!user || body.password !== FIXTURE.password) return fail(res, 401, 'UNAUTHENTICATED');
    const t = token();
    // A trusted device (ticked at an earlier code step) skips the code, like the real api.
    const rawDevice = req.headers['x-device-token'];
    if (typeof rawDevice === 'string' && devices.get(rawDevice) === user.email) {
      const active: Session = { user, stage: 'active', locale: user.locale };
      sessions.set(t, active);
      return ok(res, activeSessionResponse, {
        stage: 'active',
        sessionToken: t,
        expiresAt: inMinutes(60 * 12),
        me: me(active),
        deviceExpiresAt: inMinutes(60 * 24 * 30),
      });
    }
    sessions.set(t, { user, stage: 'pending_2fa', locale: user.locale });
    return ok(res, pendingSessionResponse, {
      stage: 'pending_2fa',
      sessionToken: t,
      expiresAt: inMinutes(15),
      maskedEmail: 'c***@example.test',
    });
  }

  if (!session) return fail(res, 401, 'UNAUTHENTICATED');

  if (route === 'POST /auth/code/verify') {
    const body = await readJson(req);
    if (session.stage !== 'pending_2fa' || body.code !== FIXTURE.code)
      return fail(res, 422, 'VALIDATION');
    sessions.delete(raw as string);
    const t = token();
    const active: Session = { ...session, stage: 'active' };
    sessions.set(t, active);
    const device = body.trustDevice === true ? token() : undefined;
    if (device) devices.set(device, session.user.email);
    return ok(res, activeSessionResponse, {
      stage: 'active',
      sessionToken: t,
      expiresAt: inMinutes(60 * 12),
      me: me(active),
      ...(device && { deviceToken: device, deviceExpiresAt: inMinutes(60 * 24 * 30) }),
    });
  }
  if (route === 'POST /auth/logout') {
    sessions.delete(raw as string);
    return ok(res, okResponse, { ok: true });
  }
  if (route === 'GET /me') return ok(res, meResponse, me(session));

  if (session.stage !== 'active') return fail(res, 401, 'UNAUTHENTICATED');
  if (route === 'PATCH /me') {
    // Validated like the real api: a bad body is 422 and changes nothing.
    const parsed = updateMeRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    session.locale = parsed.data.locale;
    return ok(res, meResponse, me(session));
  }

  // Projects: staff see every client, a client user only its own; anything else is 404.
  const visible = FIXTURE.projects.filter(
    (p) => session.user.role !== 'client' || session.user.projectIds.includes(p.id),
  );
  // Clients home (staff only): every fixture client, quiet numbers, TikTok/LinkedIn/Snapchat not connected.
  if (route === 'GET /projects') {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const platforms = [
      'whatsapp',
      'meta',
      'google',
      'tiktok',
      'linkedin',
      'snapchat',
      'website',
    ] as const;
    const rows = FIXTURE.projects.map(({ businessHours: _, ...o }) => ({
      ...o,
      newToday: 1,
      unreplied: 0,
      overdue: 0,
      leads7d: 1,
      leads28d: 1,
      leadsAll: 1,
      integrations: platforms.map((platform) => ({
        platform,
        status: ['tiktok', 'linkedin', 'snapchat'].includes(platform)
          ? 'not_connected'
          : 'connected',
      })),
    }));
    return ok(res, projectsHomeResponse, {
      totals: { newToday: rows.length, unreplied: 0, overdue: 0, toFix: 0 },
      rows: rows.filter((r) => !q || `${r.name} ${r.city} ${r.industry}`.toLowerCase().includes(q)),
    });
  }
  if (route === 'GET /projects/options') {
    return ok(res, projectOptionsResponse, {
      options: visible.map(({ businessHours: _, ...o }) => o),
    });
  }
  // Create client (super admin): added to the fixture so the switcher, home and detail all see it.
  if (route === 'POST /projects') {
    if (session.user.role !== 'super_admin') return fail(res, 403, 'FORBIDDEN');
    const parsed = createProjectRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const { name, city, industry } = parsed.data;
    if (FIXTURE.projects.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      return fail(res, 409, 'CONFLICT');
    const id = randomUUID();
    FIXTURE.projects.push({
      id,
      businessType: parsed.data.businessType ?? 'b2c',
      name,
      city,
      industry,
      color: '#776f6f',
      timezone: city === 'Morocco' ? 'Africa/Casablanca' : 'Asia/Dubai',
      businessHours: FIXTURE.projects[0]?.businessHours ?? [],
      website: null,
      hasFavicon: false,
      faviconAt: null,
    });
    return ok(res, createProjectResponse, { projectId: id });
  }
  // People (F2b Team: managers, super admin only; F10a Client users: one client's users, staff only).
  if (route === 'GET /users') {
    const query = listUsersQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!query.success) return fail(res, 422, 'VALIDATION');
    if (!staffOnly(session, query.data.kind)) return fail(res, 403, 'FORBIDDEN');
    const q = query.data;
    return ok(res, listUsersResponse, {
      users: people.filter((u) =>
        q.kind === 'manager'
          ? u.role === 'manager'
          : u.role === 'client' && u.projectId === q.projectId,
      ),
    });
  }
  // Audit log (F1e). Super admin only; a manager or a client user is 403, matching `audit.read`.
  if (route === 'GET /audit') {
    if (session.user.role !== 'super_admin') return fail(res, 403, 'FORBIDDEN');
    const query = auditQuery.safeParse({
      userId: url.searchParams.get('userId') ?? undefined,
      action: url.searchParams.get('action') ?? undefined,
      projectId: url.searchParams.get('projectId') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      cursor: url.searchParams.get('cursor') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
    });
    if (!query.success) return fail(res, 422, 'VALIDATION');
    const q = query.data;
    let rows = FIXTURE.audit.filter((row) => {
      if (q.userId && row.actorId !== q.userId) return false;
      if (q.action && row.action !== q.action) return false;
      if (q.projectId && row.projectId !== q.projectId) return false;
      if (q.from && row.at < q.from) return false;
      if (q.to && row.at > q.to) return false;
      return true;
    });
    rows.sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1));
    if (q.cursor) {
      const at = rows.findIndex((row) => row.id === q.cursor);
      rows = at >= 0 ? rows.slice(at + 1) : [];
    }
    const entries = rows.slice(0, q.limit);
    const nextCursor = rows.length > q.limit ? (entries[entries.length - 1]?.id ?? null) : null;
    return ok(res, auditPage, { entries, nextCursor });
  }
  if (route === 'POST /users/invite') {
    const parsed = inviteRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const body = parsed.data;
    if (!staffOnly(session, body.kind)) return fail(res, 403, 'FORBIDDEN');
    if (body.kind === 'client' && !FIXTURE.projects.some((p) => p.id === body.projectId))
      return fail(res, 404, 'NOT_FOUND');
    const email = body.email.toLowerCase();
    if (people.some((u) => u.email === email) || FIXTURE.users.some((u) => u.email === email))
      return fail(res, 409, 'CONFLICT');
    const user: UserSummary = {
      id: randomUUID(),
      name: body.name,
      email,
      role: body.kind,
      status: 'invited',
      projectId: body.kind === 'client' ? body.projectId : null,
      createdAt: new Date().toISOString(),
      inviteExpiresAt: inMinutes(72 * 60),
      otherProjects: 0,
    };
    people.push(user);
    noPassword.add(user.id);
    return ok(res, userSummary, user);
  }
  const resend = /^POST \/users\/([^/]+)\/invite$/.exec(route);
  if (resend) {
    const user = people.find((u) => u.id === resend[1]);
    if (!user) return fail(res, 404, 'NOT_FOUND');
    if (!staffOnly(session, user.role === 'manager' ? 'manager' : 'client'))
      return fail(res, 404, 'NOT_FOUND');
    if (user.status !== 'invited') return fail(res, 409, 'CONFLICT');
    user.inviteExpiresAt = inMinutes(72 * 60);
    return ok(res, userSummary, user);
  }
  const removeUser = /^DELETE \/projects\/([^/]+)\/client-users\/([^/]+)$/.exec(route);
  if (removeUser) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const at = people.findIndex(
      (u) => u.id === removeUser[2] && u.role === 'client' && u.projectId === removeUser[1],
    );
    if (at < 0) return fail(res, 404, 'NOT_FOUND');
    people.splice(at, 1);
    return ok(res, okResponse, { ok: true });
  }
  const status = /^POST \/users\/([^/]+)\/status$/.exec(route);
  if (status) {
    const parsed = setUserStatusRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const user = people.find((u) => u.id === status[1]);
    if (!user) return fail(res, 404, 'NOT_FOUND');
    if (!staffOnly(session, user.role === 'manager' ? 'manager' : 'client'))
      return fail(res, 403, 'FORBIDDEN');
    // Like the real api: enabling someone who never set a password puts them back to Invited, not Active.
    const next =
      parsed.data.status === 'disabled'
        ? 'disabled'
        : noPassword.has(user.id)
          ? 'invited'
          : 'active';
    if (user.status === next) return fail(res, 409, 'CONFLICT');
    user.status = next;
    user.inviteExpiresAt = null; // disabling revokes the link; enabling does not bring it back
    return ok(res, userSummary, user);
  }
  // Business hours (staff): validated with the contract, echoed back as the detail.
  const settings = /^PATCH \/projects\/([^/]+)\/settings$/.exec(route);
  if (settings) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const parsed = updateProjectSettingsRequest.safeParse(await readJson(req));
    const p = FIXTURE.projects.find((x) => x.id === settings[1]);
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    if (!p || parsed.data.projectId !== p.id) return fail(res, 404, 'NOT_FOUND');
    Object.assign(p, { timezone: parsed.data.timezone, businessHours: parsed.data.businessHours });
    return ok(res, projectDetail, p);
  }
  const businessType = /^PATCH \/projects\/([^/]+)\/business-type$/.exec(route);
  if (businessType) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const parsed = updateProjectBusinessTypeRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const p = FIXTURE.projects.find((x) => x.id === businessType[1]);
    if (!p || parsed.data.projectId !== p.id) return fail(res, 404, 'NOT_FOUND');
    Object.assign(p, { businessType: parsed.data.businessType });
    return ok(res, projectDetail, p);
  }
  // Settings → Lead qualification (staff): validated with the contract, kept per client.
  const qualificationRoute = /^(GET|PUT) \/projects\/([^/]+)\/qualification$/.exec(route);
  if (qualificationRoute) {
    const projectId = qualificationRoute[2] ?? '';
    if (session.user.role === 'client') {
      return fail(
        res,
        session.user.projectIds.includes(projectId) ? 403 : 404,
        session.user.projectIds.includes(projectId) ? 'FORBIDDEN' : 'NOT_FOUND',
      );
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    if (qualificationRoute[1] === 'GET')
      return ok(res, qualificationResponse, qualificationOf(projectId));
    const parsed = saveQualificationRequest.safeParse(await readJson(req));
    if (!parsed.success || parsed.data.projectId !== projectId) return fail(res, 422, 'VALIDATION');
    const { projectId: _id, ...saved } = parsed.data;
    qualifications.set(projectId, saved);
    return ok(res, qualificationResponse, saved);
  }
  // Pipeline stages for the automation builder's move-stage field. Staff only.
  const stagesRoute = /^GET \/projects\/([^/]+)\/stages$/.exec(route);
  if (stagesRoute) {
    const projectId = stagesRoute[1] ?? '';
    if (session.user.role === 'client') {
      const own = session.user.projectIds.includes(projectId);
      return fail(res, own ? 403 : 404, own ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    return ok(res, stagesResponse, { stages: stagesOf(projectId) });
  }
  // Pipeline board (R11): two stages, one lead, and a stage move that always succeeds. Staff only.
  const boardRoute = /^GET \/projects\/([^/]+)\/pipeline$/.exec(route);
  if (boardRoute) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    if (!FIXTURE.projects.some((x) => x.id === boardRoute[1])) return fail(res, 404, 'NOT_FOUND');
    const [first, second] = BOARD_STAGES;
    const at = (stage: { id: string; name: string; position: number }) =>
      boardCards.get(stage.id) ?? [];
    return ok(res, boardResponse, {
      columns: [first, second].map((stage) => ({
        stage,
        total: at(stage).length,
        cards: at(stage),
      })),
    });
  }
  const boardMove = /^POST \/projects\/([^/]+)\/leads\/([^/]+)\/stage$/.exec(route);
  if (boardMove) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const body = (await readJson(req)) as { stageId?: string };
    const stageId = body.stageId ?? '';
    for (const [key, cards] of boardCards) {
      const found = cards.find((c) => c.id === boardMove[2]);
      if (!found) continue;
      boardCards.set(
        key,
        cards.filter((c) => c !== found),
      );
      boardCards.set(stageId, [found, ...(boardCards.get(stageId) ?? [])]);
    }
    return ok(res, moveLeadStageResponse, {
      leadId: boardMove[2] ?? '',
      stageId,
      changed: true,
    });
  }
  // Settings → Automation rules (F12, staff). A saved rule stays at run count 0 in the stub.
  const rulesListRoute = /^(GET|POST) \/projects\/([^/]+)\/automation\/rules$/.exec(route);
  const rulePatchRoute = /^PATCH \/projects\/([^/]+)\/automation\/rules\/([^/]+)$/.exec(route);
  if (rulesListRoute || rulePatchRoute) {
    const projectId = (rulesListRoute?.[2] ?? rulePatchRoute?.[1]) || '';
    if (session.user.role === 'client') {
      const own = session.user.projectIds.includes(projectId);
      return fail(res, own ? 403 : 404, own ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const list = rulesOf(projectId);
    if (rulesListRoute?.[1] === 'GET') return ok(res, automationRulesResponse, { rules: list });
    if (rulesListRoute?.[1] === 'POST') {
      const parsed = createAutomationRuleRequest.safeParse(await readJson(req));
      if (!parsed.success) return fail(res, 422, 'VALIDATION');
      const saved = automationRule.parse({
        ...parsed.data,
        id: randomUUID(),
        runCount: 0,
        createdAt: new Date().toISOString(),
      });
      const next = [...list, saved];
      ruleLists.set(projectId, next);
      return ok(res, automationRule, saved);
    }
    const ruleId = rulePatchRoute?.[2] ?? '';
    if (!UUID.test(ruleId)) return fail(res, 404, 'NOT_FOUND');
    const parsed = patchAutomationRuleRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const index = list.findIndex((row) => row.id === ruleId);
    if (index < 0) return fail(res, 404, 'NOT_FOUND');
    const current = list[index];
    if (!current) return fail(res, 404, 'NOT_FOUND');
    const saved = automationRule.parse(
      'trigger' in parsed.data
        ? {
            ...parsed.data,
            id: current.id,
            runCount: current.runCount,
            createdAt: current.createdAt,
          }
        : { ...current, enabled: parsed.data.enabled },
    );
    const next = list.map((row) => (row.id === ruleId ? saved : row));
    ruleLists.set(projectId, next);
    return ok(res, automationRule, saved);
  }
  // Settings → Automation (F12, staff): the round-robin switch and the reply window.
  const automationRoute = /^(GET|PATCH) \/projects\/([^/]+)\/automation$/.exec(route);
  if (automationRoute) {
    const projectId = automationRoute[2] ?? '';
    if (session.user.role === 'client') {
      const own = session.user.projectIds.includes(projectId);
      return fail(res, own ? 403 : 404, own ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    if (automationRoute[1] === 'GET')
      return ok(res, automationSettingsResponse, automationOf(projectId));
    const parsed = saveAutomationSettingsRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    automations.set(projectId, parsed.data);
    return ok(res, automationSettingsResponse, parsed.data);
  }
  // Settings → Conversion feedback, mapping table (F11b, staff): validated with the contract, kept per client.
  const mappingRoute = /^(GET|PUT) \/projects\/([^/]+)\/conversion\/mappings(?:\/([^/]+))?$/.exec(
    route,
  );
  if (mappingRoute) {
    const projectId = mappingRoute[2] ?? '';
    if (session.user.role === 'client') {
      const own = session.user.projectIds.includes(projectId);
      return fail(res, own ? 403 : 404, own ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const current = mappings.get(projectId) ?? DEFAULT_MAPPINGS;
    if (mappingRoute[1] === 'GET') return ok(res, conversionMappingsResponse, { items: current });
    const params = conversionMappingParams.safeParse({ projectId, status: mappingRoute[3] });
    const body = saveConversionMappingRequest.safeParse(await readJson(req));
    if (!params.success || !body.success) return fail(res, 422, 'VALIDATION');
    const row = { status: params.data.status, ...body.data };
    mappings.set(
      projectId,
      current.map((m) => (m.status === row.status ? row : m)),
    );
    return ok(res, conversionMappingRow, row);
  }
  // Settings → Conversion feedback (F11a, staff, read-only): a sent, a failed and a skipped row for Lumière.
  const conversionRoute = /^GET \/projects\/([^/]+)\/conversion-events$/.exec(route);
  if (conversionRoute) {
    const projectId = conversionRoute[1] ?? '';
    if (session.user.role === 'client') {
      const own = session.user.projectIds.includes(projectId);
      return fail(res, own ? 403 : 404, own ? 'FORBIDDEN' : 'NOT_FOUND');
    }
    if (!FIXTURE.projects.some((x) => x.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const base = { leadId: FIXTURE.ids.sara, leadName: 'Sara Al Noor', platform: 'meta' as const };
    const items =
      projectId === FIXTURE.ids.lumiere
        ? [
            {
              ...base,
              id: '00000000-0000-4000-8000-0000000000c3',
              status: 'not_qualified' as const,
              state: 'skipped' as const,
              attempts: 0,
              error: 'no dataset',
              createdAt: '2026-11-01T10:02:00.000Z',
              sentAt: null,
            },
            {
              ...base,
              id: '00000000-0000-4000-8000-0000000000c2',
              status: 'sql' as const,
              state: 'failed' as const,
              attempts: 1,
              error: 'http_400_code_100',
              createdAt: '2026-11-01T10:01:00.000Z',
              sentAt: null,
            },
            {
              ...base,
              id: '00000000-0000-4000-8000-0000000000c1',
              status: 'mql' as const,
              state: 'sent' as const,
              attempts: 1,
              error: null,
              createdAt: '2026-11-01T10:00:00.000Z',
              sentAt: '2026-11-01T10:00:20.000Z',
            },
          ]
        : [];
    const state = new URL(req.url ?? '', 'http://x').searchParams.get('state');
    return ok(res, conversionEventsPage, {
      items: state ? items.filter((i) => i.state === state) : items,
      nextCursor: null,
    });
  }
  // Leads and contacts (F4b). Every success body is parsed with its contract before it is sent.
  const seeProject = (projectId: string) => {
    if (!FIXTURE.projects.some((p) => p.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    if (session.user.role === 'client' && !session.user.projectIds.includes(projectId))
      return fail(res, 404, 'NOT_FOUND');
    return null;
  };
  const isB2b = (projectId: string) =>
    FIXTURE.projects.some((p) => p.id === projectId && (p.businessType as string) === 'b2b');
  const staffRow = (lead: FixtureLead) => {
    const { projectId: _projectId, ...row } = lead;
    return row;
  };
  // A client user's row has no services, product or appointment (R18).
  const clientRow = (lead: FixtureLead) => {
    const { services: _s, product: _p, appointmentAt: _a, ...row } = staffRow(lead);
    return row;
  };
  const rowFor = (lead: FixtureLead) =>
    session.user.role === 'client' ? clientRow(lead) : staffRow(lead);
  // The Overview's waiting list has no owner.
  const waitingRow = (lead: FixtureLead) => {
    const { ownerId: _ownerId, ownerName: _ownerName, ...row } = clientRow(lead);
    return row;
  };
  const byNewest = (a: FixtureLead, b: FixtureLead) =>
    b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  const narrowed = (
    projectId: string,
    f: { q?: string | undefined; source?: string | undefined; owner?: string | undefined },
  ) =>
    FIXTURE.leads.filter((lead) => {
      if (lead.projectId !== projectId) return false;
      if (f.source && lead.source !== f.source) return false;
      if (f.owner === 'unassigned' && lead.ownerId !== null) return false;
      if (f.owner && f.owner !== 'unassigned' && lead.ownerId !== f.owner) return false;
      if (f.q) {
        const q = f.q.toLowerCase();
        const blob = `${lead.name ?? ''} ${lead.campaign ?? ''} ${lead.phone ?? ''}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

  // Overview (F13a): Lumière's chart data from the fixture, its tiles from the leads; every other client is empty.
  if (route === 'GET /reports/overview') {
    const parsed = projectScope.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const mine = FIXTURE.leads.filter((l) => l.projectId === parsed.data.projectId);
    const lum = parsed.data.projectId === FIXTURE.ids.lumiere;
    const days = lum
      ? FIXTURE.overview.lumiere.perDay
      : FIXTURE.overview.lumiere.perDay.map((d) => ({ date: d.date, count: 0 }));
    const leads30 = days.reduce((n, d) => n + d.count, 0);
    const share = (f: (l: FixtureLead) => boolean) =>
      mine.length ? mine.filter(f).length / mine.length : null;
    const kpis = {
      leads30,
      newToday: days.at(-1)?.count ?? 0,
      medianFirstReplyMin: lum ? FIXTURE.overview.lumiere.medianFirstReplyMin : null,
      mqlRate: share((l) => l.status === 'mql' || l.status === 'sql'),
      sqlRate: share((l) => l.status === 'sql'),
    };
    const series = { perDay: days, bySource: lum ? FIXTURE.overview.lumiere.bySource : [] };
    if (session.user.role !== 'client')
      return ok(res, overviewResponse, { view: 'staff', kpis, ...series });
    const waiting = mine.filter((l) => l.status === 'new').sort(byNewest);
    return ok(res, overviewResponse, {
      view: 'client',
      kpis: { ...kpis, waiting: waiting.length },
      ...series,
      waiting: waiting.slice(0, 5).map(waitingRow),
    });
  }
  // Reports (F13b): Lumière's two tables per range; every other client is an empty window.
  if (route === 'GET /reports/breakdown') {
    const parsed = reportsQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const lum = parsed.data.projectId === FIXTURE.ids.lumiere;
    // The fixture has the two tables for 7, 30 and 90 days; 15 reuses the 30-day one. The rest is derived from it.
    const fixtureRange = parsed.data.range === 15 ? 30 : parsed.data.range;
    const base = lum
      ? FIXTURE.breakdown.lumiere[fixtureRange]
      : FIXTURE.breakdown.empty(fixtureRange);
    const fill = <T extends { leads: number; mql: number; sql: number }>(row: T) => ({
      ...row,
      new: Math.max(row.leads - row.mql - row.sql, 0),
      notQualified: 0,
      mqlRate: row.leads ? row.mql / row.leads : 0,
      sqlRate: row.leads ? row.sql / row.leads : 0,
      medianReplyMin: null,
      previousLeads: Math.round(row.leads * 0.8),
    });
    const bySource = base.bySource.map(fill);
    const total = (key: 'leads' | 'mql' | 'sql' | 'new') =>
      bySource.reduce((n, r) => n + r[key], 0);
    const leadsTotal = total('leads');
    const body = {
      ...base,
      range: parsed.data.range,
      custom: false,
      bySource,
      byCampaign: base.byCampaign.map((c) =>
        fill({
          ...c,
          campaignName: c.campaign && !/^\d+$/.test(c.campaign) ? c.campaign : null,
          campaignId: c.campaign && /^\d+$/.test(c.campaign) ? c.campaign : null,
        }),
      ),
      byStatus: [{ status: 'new' as const, ...fill({ leads: leadsTotal, mql: 0, sql: 0 }) }],
      // Owner rows are per-manager data: staff only.
      ...(session.user.role === 'client'
        ? {}
        : {
            byOwner: [
              { ownerId: null, ownerName: null, ...fill({ leads: leadsTotal, mql: 0, sql: 0 }) },
            ],
          }),
      byWeekday: [0, 0, 0, leadsTotal, 0, 0, 0],
      response: {
        medianMin: null,
        p90Min: null,
        replied: 0,
        buckets: { fast: 0, quick: 0, slow: 0, late: 0 },
      },
      previousPerDay: [Math.round(leadsTotal * 0.8)],
      totals: {
        leads: leadsTotal,
        new: total('new'),
        mql: total('mql'),
        sql: total('sql'),
        notQualified: 0,
        mqlRate: leadsTotal ? total('mql') / leadsTotal : null,
        sqlRate: leadsTotal ? total('sql') / leadsTotal : null,
      },
      previous: { leads: Math.round(leadsTotal * 0.8), mql: 0, sql: 0, notQualified: 0 },
      perDay: [{ date: base.to, count: leadsTotal }],
      byHour: Array.from({ length: 24 }, (_, h) => (h === 10 ? leadsTotal : 0)),
      campaigns: base.byCampaign.flatMap((c) => (c.campaign ? [c.campaign] : [])),
    };
    return ok(res, reportsBreakdown, body);
  }
  if (route === 'GET /leads') {
    const parsed = leadsQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const base = narrowed(parsed.data.projectId, parsed.data);
    const tabbed =
      parsed.data.tab === 'all'
        ? base
        : base.filter((lead) =>
            parsed.data.tab === 'unreviewed'
              ? lead.status === 'new'
              : lead.status === parsed.data.tab,
          );
    const from = (parsed.data.page - 1) * parsed.data.limit;
    const rows = [...tabbed]
      .sort(byNewest)
      .slice(from, from + parsed.data.limit)
      .map(rowFor);
    const counts = {
      all: base.length,
      unreviewed: base.filter((lead) => lead.status === 'new').length,
      mql: base.filter((lead) => lead.status === 'mql').length,
      sql: base.filter((lead) => lead.status === 'sql').length,
      not_qualified: base.filter((lead) => lead.status === 'not_qualified').length,
    };
    const sources = [
      ...new Set(
        FIXTURE.leads.filter((l) => l.projectId === parsed.data.projectId).map((l) => l.source),
      ),
    ];
    return ok(res, leadsPage, {
      view: session.user.role === 'client' ? 'client' : 'staff',
      counts,
      total: tabbed.length,
      sources,
      rows,
      owners: [{ id: FIXTURE.ids.rami, name: 'Rami Haddad', active: true }],
    });
  }

  if (route === 'POST /leads/export') {
    const parsed = leadExportRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    if (session.user.role === 'client' && parsed.data.owner) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const base = narrowed(parsed.data.projectId, parsed.data);
    const tabbed =
      parsed.data.tab === 'all'
        ? base
        : base.filter((lead) =>
            parsed.data.tab === 'unreviewed'
              ? lead.status === 'new'
              : lead.status === parsed.data.tab,
          );
    const rows = [...tabbed].sort(byNewest).map((lead) => {
      return {
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        source: lead.source,
        campaign: lead.campaign,
        status: lead.status,
        reason: lead.reason,
        receivedAt: lead.createdAt,
        ownerName: lead.ownerName,
      };
    });
    return ok(res, leadExportRows, {
      view: session.user.role === 'client' ? 'client' : 'staff',
      rows,
    });
  }

  const marked = /^POST \/leads\/([^/]+)\/status$/.exec(route);
  if (marked) {
    if (!UUID.test(marked[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = markLeadRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const lead = FIXTURE.leads.find(
      (l) => l.id === marked[1] && l.projectId === parsed.data.projectId,
    );
    if (!lead) return fail(res, 404, 'NOT_FOUND');
    if (
      parsed.data.to === 'not_qualified' &&
      (!parsed.data.reason ||
        !qualificationOf(parsed.data.projectId).reasons.includes(parsed.data.reason))
    ) {
      return fail(res, 422, 'VALIDATION');
    }
    lead.status = parsed.data.to;
    lead.reason = parsed.data.to === 'not_qualified' ? (parsed.data.reason ?? null) : null;
    for (const chat of FIXTURE.inbox.chats) {
      const linked = chat.lead;
      if (linked?.id === lead.id) {
        chat.lead = { id: lead.id, status: lead.status as typeof linked.status };
      }
    }
    return ok(res, markLeadResponse, {
      view: session.user.role === 'client' ? 'client' : 'staff',
      lead: rowFor(lead),
      // Staff fixture always queues one outbox row, so the toast says it was sent to the ad platform.
      outboxQueued: session.user.role === 'client' ? 0 : 1,
    });
  }

  const assigned = /^POST \/leads\/([^/]+)\/assign$/.exec(route);
  if (assigned) {
    if (!UUID.test(assigned[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = assignLeadRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const lead = FIXTURE.leads.find(
      (l) => l.id === assigned[1] && l.projectId === parsed.data.projectId,
    );
    if (!lead) return fail(res, 404, 'NOT_FOUND');
    if (parsed.data.ownerId && parsed.data.ownerId !== FIXTURE.ids.rami)
      return fail(res, 422, 'VALIDATION');
    lead.ownerId = parsed.data.ownerId;
    lead.ownerName = parsed.data.ownerId ? 'Rami Haddad' : null;
    return ok(res, assignLeadResponse, { lead: clientRow(lead) });
  }

  // L7: edit and delete a lead (staff only). The fake keeps the same rules the api states: a phone is a valid number,
  // a number another lead holds is a conflict, and a deleted lead is gone for good.
  const edited = /^PATCH \/leads\/([^/]+)$/.exec(route);
  if (edited) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    if (!UUID.test(edited[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = updateLeadRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const lead = FIXTURE.leads.find(
      (l) => l.id === edited[1] && l.projectId === parsed.data.projectId,
    );
    if (!lead) return fail(res, 404, 'NOT_FOUND');
    const { name, phone, email, campaign, services, product, appointment } = parsed.data;
    const issue = (path: string, code: string) => ({ issues: [{ path, code }] });
    let e164: string | null | undefined;
    if (phone !== undefined) {
      const digits = (phone ?? '').replace(/[^\d+]/g, '');
      if (phone && !/^\+\d{8,15}$/.test(digits)) {
        return fail(res, 422, 'VALIDATION', issue('phone', 'phone_invalid'));
      }
      e164 = phone ? digits : null;
      const taken = FIXTURE.leads.some(
        (l) => l.id !== lead.id && l.projectId === lead.projectId && l.phone === e164,
      );
      if (e164 && taken) return fail(res, 409, 'CONFLICT', issue('phone', 'phone_taken'));
    }
    if (email && !email.includes('@')) {
      return fail(res, 422, 'VALIDATION', issue('email', 'email_invalid'));
    }
    if (name !== undefined) lead.name = name || null;
    if (e164 !== undefined) {
      lead.phone = e164;
      lead.phoneDisplay = e164
        ? `${e164.slice(0, 4)} ${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`
        : null;
    }
    if (email !== undefined) lead.email = email ? email.toLowerCase() : null;
    if (campaign !== undefined) lead.campaign = campaign || null;
    if (services !== undefined) lead.services = services || null;
    if (product !== undefined) lead.product = product || null;
    // Every fixture client is in Dubai (UTC+4).
    if (appointment !== undefined) {
      lead.appointmentAt = appointment ? new Date(`${appointment}+04:00`).toISOString() : null;
    }
    return ok(res, updateLeadResponse, { lead: staffRow(lead), changed: true });
  }

  const removed = /^DELETE \/leads\/([^/]+)$/.exec(route);
  if (removed) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    // A card on the stubbed board: the lead leaves the board too (R11).
    for (const [stageId, cards] of boardCards) {
      if (!cards.some((c) => c.id === removed[1])) continue;
      boardCards.set(
        stageId,
        cards.filter((c) => c.id !== removed[1]),
      );
      return ok(res, okResponse, { ok: true });
    }
    if (!UUID.test(removed[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = deleteLeadRequest.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const at = FIXTURE.leads.findIndex(
      (l) => l.id === removed[1] && l.projectId === parsed.data.projectId,
    );
    if (at === -1) return fail(res, 404, 'NOT_FOUND');
    FIXTURE.leads.splice(at, 1);
    return ok(res, okResponse, { ok: true });
  }

  // Support tickets (R19): an in-memory list; a client user raises, staff mark.
  if (url.pathname === '/tickets' || url.pathname.startsWith('/tickets/')) {
    const staff = session.user.role !== 'client';
    const body = req.method === 'POST' ? await readJson(req) : null;
    const answer = (k: FakeTicket) => {
      const { message, changedBy, ...ticket } = k;
      return ok(
        res,
        ticketDetail,
        staff
          ? { view: 'staff', ticket, message, statusChangedByName: changedBy }
          : { view: 'client', ticket, message },
      );
    };
    if (route === 'GET /tickets') {
      const q = ticketsQuery.safeParse(Object.fromEntries(url.searchParams));
      if (!q.success) return fail(res, 422, 'VALIDATION');
      if (!q.data.projectId && !staff) return fail(res, 403, 'FORBIDDEN');
      const denied = q.data.projectId ? seeProject(q.data.projectId) : null;
      if (denied) return denied;
      const inScope = fakeTickets.filter(
        (k) => !q.data.projectId || k.projectId === q.data.projectId,
      );
      const counts = { open: 0, in_progress: 0, resolved: 0 };
      for (const k of inScope) counts[k.status]++;
      const rows = inScope.filter((k) => !q.data.status || k.status === q.data.status);
      const from = (q.data.page - 1) * q.data.limit;
      return ok(res, ticketsPage, {
        rows: rows
          .slice(from, from + q.data.limit)
          .map(({ message: _m, changedBy: _c, ...ticket }) => ticket),
        total: rows.length,
        counts,
      });
    }
    if (route === 'POST /tickets') {
      const parsed = createTicketRequest.safeParse(body);
      if (!parsed.success) return fail(res, 422, 'VALIDATION');
      if (staff) return fail(res, 403, 'FORBIDDEN');
      const { projectId, subject, message } = parsed.data;
      const denied = seeProject(projectId);
      if (denied) return denied;
      const created: FakeTicket = {
        id: randomUUID(),
        projectId,
        projectName: FIXTURE.projects.find((x) => x.id === projectId)?.name ?? '',
        subject,
        message,
        status: 'open',
        createdByName: session.user.name,
        createdAt: new Date().toISOString(),
        statusChangedAt: null,
        changedBy: null,
      };
      fakeTickets.unshift(created);
      return answer(created);
    }
    const one = /^(GET|POST) \/tickets\/([^/]+?)(\/status)?$/.exec(route);
    const mark = one?.[3] ? setTicketStatusRequest.safeParse(body) : null;
    const projectId = mark?.success ? mark.data.projectId : url.searchParams.get('projectId');
    const denied = seeProject(projectId ?? '');
    if (denied) return denied;
    const found = fakeTickets.find((k) => k.id === one?.[2] && k.projectId === projectId);
    if (!found) return fail(res, 404, 'NOT_FOUND');
    if (mark?.success) {
      if (!staff) return fail(res, 403, 'FORBIDDEN');
      found.status = mark.data.status;
      found.statusChangedAt = new Date().toISOString();
      found.changedBy = session.user.name;
    }
    return answer(found);
  }

  // Tasks (F8b, staff only): an in-memory list. A client user never gets one.
  const ASSIGNEES = [{ id: FIXTURE.ids.rami, name: 'Rami Haddad' }];
  const tasksOf = (projectId: string, leadId?: string) =>
    fakeTasks.filter((k) => k.projectId === projectId && (!leadId || k.leadId === leadId));
  const taskPatch = /^PATCH \/projects\/([^/]+)\/tasks\/([^/]+)$/.exec(route);
  if (taskPatch) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
    const found = fakeTasks.find((k) => k.id === taskPatch[2] && k.projectId === taskPatch[1]);
    if (!found) return fail(res, 404, 'NOT_FOUND');
    const parsed = updateTaskRequest.safeParse(await readJson(req));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    if (parsed.data.title) found.title = parsed.data.title;
    if (parsed.data.due) {
      found.due = parsed.data.due;
      found.dueAt = new Date(`${parsed.data.due}:00.000Z`).toISOString();
    }
    return ok(res, taskShape, found);
  }
  const tasksRoute = /^(GET|POST) \/projects\/([^/]+)\/tasks(?:\/([^/]+)\/done)?$/.exec(route);
  if (tasksRoute) {
    const projectId = tasksRoute[2] ?? '';
    const denied = seeProject(projectId);
    if (denied) return denied;
    const zone = FIXTURE.projects.find((x) => x.id === projectId)?.timezone ?? 'Asia/Dubai';
    if (tasksRoute[3]) {
      const found = fakeTasks.find((k) => k.id === tasksRoute[3] && k.projectId === projectId);
      if (!found) return fail(res, 404, 'NOT_FOUND');
      found.doneAt ??= new Date().toISOString();
      return ok(res, taskShape, found);
    }
    if (tasksRoute[1] === 'GET') {
      const want = url.searchParams.get('status') ?? 'open';
      const rows = tasksOf(projectId).filter((k) => (want === 'done' ? k.doneAt : !k.doneAt));
      return ok(res, tasksResponse, { tasks: rows, assignees: ASSIGNEES, timezone: zone });
    }
    const parsed = createTaskRequest.safeParse(await readJson(req));
    if (!parsed.success || parsed.data.projectId !== projectId) return fail(res, 422, 'VALIDATION');
    const lead = FIXTURE.leads.find((l) => l.id === parsed.data.leadId);
    const created: Task = {
      id: randomUUID(),
      projectId,
      leadId: parsed.data.leadId ?? null,
      leadName: lead?.name ?? null,
      title: parsed.data.title,
      dueAt: new Date(`${parsed.data.due}:00.000Z`).toISOString(),
      due: parsed.data.due,
      doneAt: null,
      assigneeId: parsed.data.assigneeId ?? null,
      assigneeName: parsed.data.assigneeId ? 'Rami Haddad' : null,
      overdue: false,
      createdAt: new Date().toISOString(),
    };
    fakeTasks.push(created);
    return ok(res, taskShape, created);
  }

  const oneLead = /^GET \/leads\/([^/]+)$/.exec(route);
  if (oneLead) {
    if (!UUID.test(oneLead[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = projectScope.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const lead = FIXTURE.leads.find(
      (l) => l.id === oneLead[1] && l.projectId === parsed.data.projectId,
    );
    if (!lead) return fail(res, 404, 'NOT_FOUND');
    if (session.user.role === 'client') {
      return ok(res, leadDetail, {
        view: 'client',
        lead: clientRow(lead),
        qualification: qualificationOf(lead.projectId),
        owners: ASSIGNEES,
        tasks: tasksOf(lead.projectId, lead.id),
        assignees: ASSIGNEES,
      });
    }
    return ok(res, leadDetail, {
      view: 'staff',
      lead: staffRow(lead),
      qualification: qualificationOf(lead.projectId),
      whatsappState: 'none',
      owners: ASSIGNEES,
      tasks: tasksOf(lead.projectId, lead.id),
      assignees: ASSIGNEES,
      timeline: [
        {
          id: `b${lead.id.slice(1)}`,
          kind: 'created',
          data: { source: lead.source },
          actorKind: 'system',
          actorName: null,
          at: lead.createdAt,
        },
      ],
    });
  }

  if (route === 'GET /contacts' || route.startsWith('GET /contacts/')) {
    if (session.user.role === 'client') return fail(res, 403, 'FORBIDDEN');
  }
  if (route === 'GET /contacts') {
    const parsed = contactsQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const q = parsed.data.q?.toLowerCase();
    const rows = FIXTURE.contacts
      .filter((c) => c.projectId === parsed.data.projectId)
      .map((c) => {
        const own = FIXTURE.leads
          .filter((l) => c.leadIds.includes(l.id) && l.projectId === c.projectId)
          .sort(byNewest);
        const latest = own[0];
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          phoneDisplay: c.phoneDisplay,
          email: c.email,
          leadCount: own.length,
          latestStatus: latest?.status ?? null,
          lastActivityAt: latest?.createdAt ?? null,
          company: null as { domain: string; people: number } | null,
        };
      })
      .filter((row) => row.leadCount > 0)
      .filter((row) => {
        if (!q) return true;
        const blob = `${row.name ?? ''} ${row.email ?? ''} ${row.phone ?? ''}`.toLowerCase();
        return blob.includes(q);
      })
      .sort(
        (a, b) =>
          (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '') ||
          b.id.localeCompare(a.id),
      );
    // R16: a B2B client shows one row per company domain. (The api also leaves public mail providers apart.)
    const shown: typeof rows = [];
    for (const row of rows) {
      const domain = isB2b(parsed.data.projectId) ? row.email?.split('@')[1] : undefined;
      const first = domain ? shown.find((r) => r.email?.endsWith(`@${domain}`)) : undefined;
      if (!first || !domain) {
        shown.push(row);
        continue;
      }
      first.company = { domain, people: (first.company?.people ?? 1) + 1 };
      first.leadCount += row.leadCount;
    }
    const from = (parsed.data.page - 1) * parsed.data.limit;
    return ok(res, contactsPage, {
      rows: shown.slice(from, from + parsed.data.limit),
      total: shown.length,
    });
  }
  const oneContact = /^GET \/contacts\/([^/]+)$/.exec(route);
  if (oneContact) {
    if (!UUID.test(oneContact[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const parsed = projectScope.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return fail(res, 422, 'VALIDATION');
    const denied = seeProject(parsed.data.projectId);
    if (denied) return denied;
    const contact = FIXTURE.contacts.find(
      (c) => c.id === oneContact[1] && c.projectId === parsed.data.projectId,
    );
    if (!contact) return fail(res, 404, 'NOT_FOUND');
    const domain = isB2b(contact.projectId) ? contact.email?.split('@')[1] : undefined;
    const people = domain
      ? FIXTURE.contacts.filter(
          (c) => c.projectId === contact.projectId && c.email?.endsWith(`@${domain}`),
        )
      : [];
    const own = (people.length > 1 ? people : [contact])
      .flatMap((c) =>
        FIXTURE.leads
          .filter((l) => c.leadIds.includes(l.id) && l.projectId === c.projectId)
          .map((l) => ({ ...l, contactId: c.id })),
      )
      .sort(byNewest);
    if (own.length === 0) return fail(res, 404, 'NOT_FOUND');
    return ok(res, contactProfile, {
      company:
        domain && people.length > 1
          ? {
              domain,
              people: people.map((c) => ({
                id: c.id,
                name: c.name,
                phoneDisplay: c.phoneDisplay,
                email: c.email,
                leadCount: c.leadIds.length,
              })),
            }
          : null,
      contact: {
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
        phoneDisplay: contact.phoneDisplay,
        email: contact.email,
        createdAt: contact.createdAt,
      },
      leads: own.map((l) => ({ ...staffRow(l), contactId: l.contactId })),
      chats: [],
      notes: [],
      statusChanges: [],
    });
  }

  // Inbox (F3c): same shapes for staff and client; client of another project gets 404.
  const inboxSummaryRoute = /^GET \/projects\/([^/]+)\/inbox\/summary$/.exec(route);
  if (inboxSummaryRoute) {
    const projectId = inboxSummaryRoute[1] ?? '';
    if (!UUID.test(projectId)) return fail(res, 422, 'VALIDATION');
    if (!visible.some((p) => p.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    return ok(res, inboxSummary, {
      numbers: FIXTURE.inbox.numbers,
      unreadChats: FIXTURE.inbox.numbers.reduce((n, x) => n + x.unreadChats, 0),
      totalChats: FIXTURE.inbox.chats.length,
      servedAt: new Date().toISOString(),
    });
  }

  const inboxChatsRoute = /^GET \/projects\/([^/]+)\/inbox\/chats$/.exec(route);
  if (inboxChatsRoute) {
    const projectId = inboxChatsRoute[1] ?? '';
    if (!UUID.test(projectId)) return fail(res, 422, 'VALIDATION');
    if (!visible.some((p) => p.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const tab = url.searchParams.get('tab') ?? 'all';
    const numberId = url.searchParams.get('numberId');
    const q = url.searchParams.get('q')?.toLowerCase() ?? '';
    let rows = [...FIXTURE.inbox.chats];
    if (tab === 'unread') rows = rows.filter((c) => c.unreadCount > 0);
    if (numberId) rows = rows.filter((c) => c.numberId === numberId);
    if (q.length >= 2) {
      rows = rows.filter(
        (c) =>
          (c.contactName ?? '').toLowerCase().includes(q) ||
          c.contactPhone.includes(q) ||
          (c.lastPreview ?? '').toLowerCase().includes(q),
      );
    }
    return ok(res, inboxChatsPage, { chats: rows, nextCursor: null });
  }

  const inboxThreadRoute = /^GET \/projects\/([^/]+)\/inbox\/chats\/([^/]+)\/messages$/.exec(route);
  if (inboxThreadRoute) {
    const projectId = inboxThreadRoute[1] ?? '';
    const conversationId = inboxThreadRoute[2] ?? '';
    if (!UUID.test(projectId) || !UUID.test(conversationId)) return fail(res, 422, 'VALIDATION');
    if (!visible.some((p) => p.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const chat = FIXTURE.inbox.chats.find((c) => c.conversationId === conversationId);
    if (!chat) return fail(res, 404, 'NOT_FOUND');
    const before = url.searchParams.get('before');
    if (before) {
      return ok(res, inboxThreadPage, {
        chat,
        messages: FIXTURE.inbox.threadOlder,
        nextCursor: null,
      });
    }
    return ok(res, inboxThreadPage, {
      chat,
      messages: FIXTURE.inbox.threadNewest,
      nextCursor: 'older-page',
    });
  }

  const inboxReadRoute = /^POST \/projects\/([^/]+)\/inbox\/chats\/([^/]+)\/read$/.exec(route);
  if (inboxReadRoute) {
    const projectId = inboxReadRoute[1] ?? '';
    const conversationId = inboxReadRoute[2] ?? '';
    if (!UUID.test(projectId) || !UUID.test(conversationId)) return fail(res, 422, 'VALIDATION');
    if (!visible.some((p) => p.id === projectId)) return fail(res, 404, 'NOT_FOUND');
    const chat = FIXTURE.inbox.chats.find((c) => c.conversationId === conversationId);
    if (!chat) return fail(res, 404, 'NOT_FOUND');
    const body = await readJson(req);
    chat.unreadCount = 0;
    return ok(res, markChatReadResponse, {
      readUpTo: typeof body.readUpTo === 'string' ? body.readUpTo : new Date().toISOString(),
    });
  }

  if (route === 'GET /me/tours') {
    return ok(res, tourStatesResponse, { tours: toursOf(session.user) });
  }
  const putTour = /^PUT \/me\/tours\/([^/]+)$/.exec(route);
  if (putTour) {
    const id = putTour[1] ?? '';
    if (id !== 'welcome') return fail(res, 400, 'tour_unknown');
    const parsed = tourProgressInput.safeParse(await readJson(req));
    if (!parsed.success || parsed.data.version !== 1) return fail(res, 422, 'VALIDATION');
    const max = session.user.role === 'client' ? 7 : session.user.role === 'manager' ? 8 : 9;
    if (parsed.data.stepIndex >= max) return fail(res, 422, 'VALIDATION');
    const existing = (tourRows.get(session.user.userId) ?? []).find(
      (row) => row.tourId === 'welcome',
    );
    // A finished tour stays finished. Step 0 in progress is a replay and may overwrite it.
    if (
      existing &&
      existing.version === parsed.data.version &&
      existing.status !== 'in_progress' &&
      parsed.data.status === 'in_progress' &&
      parsed.data.stepIndex !== 0
    ) {
      return ok(res, tourState, existing);
    }
    const row: TourState = { tourId: 'welcome', ...parsed.data };
    tourRows.set(session.user.userId, [row]);
    return ok(res, tourState, row);
  }
  const resetTour = /^POST \/users\/([^/]+)\/tours\/([^/]+)\/reset$/.exec(route);
  if (resetTour) {
    if (session.user.role !== 'super_admin') return fail(res, 403, 'FORBIDDEN');
    if ((resetTour[2] ?? '') !== 'welcome') return fail(res, 400, 'tour_unknown');
    tourRows.set(resetTour[1] ?? '', []);
    return ok(res, okResponse, { ok: true });
  }

  const detail = /^GET \/projects\/([^/]+)$/.exec(route);
  if (detail) {
    // The real api validates the id before access: a malformed one is 422 for every role.
    if (!UUID.test(detail[1] ?? '')) return fail(res, 422, 'VALIDATION');
    const p = visible.find((x) => x.id === detail[1]);
    return p ? ok(res, projectDetail, p) : fail(res, 404, 'NOT_FOUND');
  }
  return fail(res, 404, 'NOT_FOUND');
});

server.listen(port, () => {
  console.log(JSON.stringify({ msg: 'fake api listening', port }));
});
