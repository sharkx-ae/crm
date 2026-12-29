import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { type Action, can, type Session } from '../../contracts/session.ts';
import { getContext } from '../context/index.ts';
import { AppError } from '../errors/index.ts';
import { chargeMobileAddress } from './mobile-limit.ts';
import { stopReading } from './unread-body.ts';

// The only way to register an api route. Access level, authorisation, validation and auditing are declared
// next to the handler, and the plugin refuses any route registered without going through here (plan §4.1).
export type RouteAccess = 'public' | 'anon' | 'pending' | 'session';

/**
 * Who calls the route. Absent = web (the BFF): needs `x-internal-token` and reads the session from `x-session-token`.
 * `'mobile'` = the phone app (M2): public network, no internal token, the session from `Authorization: Bearer`, the
 * client address from the socket only. Mobile routes live under `/m/v1/` and nothing else does.
 */
export type RouteChannel = 'mobile';
export const MOBILE_PREFIX = '/m/v1/';

/** The raw session token a request carries on its channel, or undefined. */
export function sessionTokenOf(
  headers: Record<string, string | string[] | undefined>,
  channel: RouteChannel | undefined,
): string | undefined {
  if (channel === 'mobile') {
    const auth = headers.authorization;
    const m = typeof auth === 'string' ? /^Bearer (\S+)$/.exec(auth) : null;
    return m?.[1];
  }
  const raw = headers['x-session-token'];
  return typeof raw === 'string' ? raw : undefined;
}

/** The session a `pending` or `session` route needs, or the 401 it answers without one. */
export async function requireSession(
  app: FastifyInstance,
  req: FastifyRequest,
  access: RouteAccess,
  channel: RouteChannel | undefined,
): Promise<ResolvedSession> {
  const raw = sessionTokenOf(req.headers, channel);
  const resolved = raw ? await app.sessionResolver(raw) : null;
  if (!resolved) throw new AppError('UNAUTHENTICATED');
  if (access === 'session' && resolved.stage !== 'active') {
    throw new AppError('UNAUTHENTICATED', { details: { stage: resolved.stage } });
  }
  return resolved;
}

// M22-01: the phone's routes are on the open internet, so who is asking is settled before their body is read (16 MB
// for a file). Runs as the route's own `onRequest`, after the app's hooks (request id, context, address).
// A body may take up to a minute to arrive. A session that was ended, or a person who was disabled or removed from the
// project in that time, must not write any more, and the services trust the session they are given: when the body was not
// all here at the first look, the handler looks again (without charging the address a second time).
const admitPhone = (access: RouteAccess) =>
  async function admit(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    try {
      // Capped per address before the token is even looked up.
      await chargeMobileAddress(req.sx.ip);
      const session = await requireSession(req.server, req, access, 'mobile');
      // `complete` is false only for a real socket with body bytes still to come (`app.inject` has no such field).
      req.sx.phone = { session, bodyToCome: req.raw.complete === false };
    } catch (e) {
      stopReading(req, reply);
      throw e;
    }
  };

/** What `resolveSession` returns: the contract session plus what the auth module needs to rotate and revoke. */
export type ResolvedSession = Session & { sessionId: string; name: string; email: string };
export type SessionResolver = (raw: string, now?: Date) => Promise<ResolvedSession | null>;

type Schema = z.ZodType | undefined;
type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined;
type Input<B, Q, P> = { body: Infer<B>; query: Infer<Q>; params: Infer<P> };

export type RouteSpec<
  A extends RouteAccess,
  B extends Schema,
  Q extends Schema,
  P extends Schema,
  R extends z.ZodType,
> = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  access: A;
  /** Absent = web. See RouteChannel. */
  channel?: RouteChannel;
  /**
   * `session` routes need one: a fixed action, `'self'` (any signed-in user, acting on itself), or a function of
   * the validated input. A client asking about a project that is not its own gets 404, never 403.
   */
  action?: Action | 'self' | ((input: Input<B, Q, P>) => { action: Action; projectId?: string });
  body?: B;
  query?: Q;
  params?: P;
  response: R;
  /** Overrides Fastify's default body limit for this route only (the CSV upload). */
  bodyLimit?: number;
  /**
   * Every mutating route declares how many audit rows its handler writes: exactly one ('one'), none ('none'), a
   * fixed number when one request is several audited mutations, or `{ counts }` when the total depends on the
   * input (create a project writes project.created, and user.invited only when a first user is given).
   */
  audit?: AuditDeclaration;
};

export type AuditDeclaration = 'one' | 'none' | { count: number } | { counts: number[] };

/** One exact total, a set of allowed totals, or null when the route promises none. */
export function expectedAuditRows(
  audit: AuditDeclaration | undefined,
): number | readonly number[] | null {
  if (audit === 'one') return 1;
  if (audit && typeof audit === 'object') return 'counts' in audit ? audit.counts : audit.count;
  return null;
}

/** `{ counts }` is a set: at least two different whole numbers, each at least 1. */
function validAuditCounts(counts: readonly number[]): boolean {
  if (counts.length < 2) return false;
  const seen = new Set<number>();
  for (const n of counts) {
    if (!Number.isInteger(n) || n < 1 || seen.has(n)) return false;
    seen.add(n);
  }
  return true;
}

export type RouteContext<
  A extends RouteAccess,
  B extends Schema,
  Q extends Schema,
  P extends Schema,
> = Input<B, Q, P> & {
  req: FastifyRequest;
  reply: FastifyReply;
  /** Client IP: `x-client-ip` from web after the internal token check, otherwise the socket (trustProxy 1). */
  ip: string;
  session: A extends 'pending' | 'session' ? ResolvedSession : null;
};

export type RouteConfig = {
  sharkx: true;
  access: RouteAccess;
  channel?: RouteChannel;
  spec: AnySpec;
};
type AnySpec = {
  method: string;
  url: string;
  access: RouteAccess;
  channel?: RouteChannel;
  action?: unknown;
  audit?: AuditDeclaration;
};

/** Every route defined in this process, for the structure tests. Keyed by `METHOD url`. */
export const routeSpecs = new Map<string, AnySpec>();

declare module 'fastify' {
  interface FastifyInstance {
    sessionResolver: SessionResolver;
    /** True in NODE_ENV=test: an audited mutating route must write a total it declared. */
    sharkxAssertAudit: boolean;
  }
  interface FastifyRequest {
    /** `phone`: who a phone request is, resolved in `onRequest` before its body was read (M22-01). */
    sx: { ip: string; userId?: string; phone?: { session: ResolvedSession; bodyToCome: boolean } };
  }
}

/** Field paths and issue codes only: never the submitted values. */
function validationError(err: z.ZodError): AppError {
  const issues = err.issues.map((i) => ({ path: i.path.join('.'), code: i.code }));
  return new AppError('VALIDATION', { details: { issues } });
}

function parse<T extends z.ZodType>(schema: T | undefined, value: unknown): z.infer<T> | undefined {
  if (!schema) return undefined;
  const res = schema.safeParse(value);
  if (!res.success) throw validationError(res.error);
  return res.data;
}

export function defineRoute<
  A extends RouteAccess,
  B extends Schema = undefined,
  Q extends Schema = undefined,
  P extends Schema = undefined,
  R extends z.ZodType = z.ZodType,
>(
  app: FastifyInstance,
  spec: RouteSpec<A, B, Q, P, R>,
  handler: (c: RouteContext<A, B, Q, P>) => Promise<z.input<R>>,
): void {
  const label = `${spec.method} ${spec.url}`;
  if (spec.channel === 'mobile' && spec.access === 'public') {
    throw new Error(
      `${label}: a mobile route is never public (it still needs a session or a rate-limited sign-in)`,
    );
  }
  if ((spec.channel === 'mobile') !== spec.url.startsWith(MOBILE_PREFIX)) {
    throw new Error(`${label}: exactly the mobile routes live under ${MOBILE_PREFIX}`);
  }
  if (spec.access === 'session' && !spec.action) {
    throw new Error(`${label}: a session route must declare its can() action (or 'self')`);
  }
  if (spec.access !== 'session' && spec.action) {
    throw new Error(`${label}: only session routes take an action`);
  }
  if (spec.method !== 'GET' && !spec.audit) {
    throw new Error(
      `${label}: a mutating route must declare audit: 'one' | 'none' | { count } | { counts }`,
    );
  }
  if (typeof spec.audit === 'object') {
    if ('counts' in spec.audit) {
      if ('count' in spec.audit || !validAuditCounts(spec.audit.counts)) {
        throw new Error(
          `${label}: audit { counts } must be at least two distinct whole numbers, each at least 1`,
        );
      }
    } else if (!(Number.isInteger(spec.audit.count) && spec.audit.count >= 2)) {
      throw new Error(
        `${label}: audit { count } must be a whole number of at least 2 (use 'one' or 'none' otherwise)`,
      );
    }
  }
  routeSpecs.set(label, spec);
  const needsSession = spec.access === 'pending' || spec.access === 'session';

  const config: RouteConfig = { sharkx: true, access: spec.access, channel: spec.channel, spec };

  app.route({
    method: spec.method,
    url: spec.url,
    config,
    ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
    // M22-01: a phone route says no before Fastify reads the body. Web routes get no such hook and keep their order.
    ...(spec.channel === 'mobile' && needsSession ? { onRequest: admitPhone(spec.access) } : {}),
    handler: async (req, reply) => {
      // 1. who is asking (before anything about the input is revealed)
      let session: ResolvedSession | null = null;
      if (needsSession) {
        if (spec.channel === 'mobile') {
          // Charged and resolved already (`admitPhone`). Nothing kept means the hook did not run: refuse.
          const kept = req.sx.phone;
          if (!kept) throw new AppError('UNAUTHENTICATED');
          session = kept.bodyToCome
            ? await requireSession(app, req, spec.access, spec.channel)
            : kept.session;
        } else {
          session = await requireSession(app, req, spec.access, spec.channel);
        }
        req.sx.userId = session.userId;
      }

      // 2. what they sent
      const input = {
        body: parse(spec.body, req.body),
        query: parse(spec.query, req.query),
        params: parse(spec.params, req.params),
      } as Input<B, Q, P>;

      // 3. what they may do
      if (spec.access === 'session' && session && spec.action !== 'self') {
        const want: { action: Action; projectId?: string } =
          typeof spec.action === 'function'
            ? spec.action(input)
            : { action: spec.action as Action };
        if (!can(session, want.action, want.projectId)) {
          const foreign =
            session.role === 'client' &&
            want.projectId !== undefined &&
            !session.projectIds.includes(want.projectId);
          throw new AppError(foreign ? 'NOT_FOUND' : 'FORBIDDEN');
        }
      }

      const out = await handler({
        ...input,
        req,
        reply,
        ip: req.sx.ip,
        session: session as RouteContext<A, B, Q, P>['session'],
      });

      // Test mode: a mutating route must have written a total its declaration allows (plan §6.6).
      const want = expectedAuditRows(spec.audit);
      const got = getContext().auditCount;
      const matches = typeof want === 'number' ? got === want : (want?.includes(got) ?? false);
      if (want !== null && req.server.sharkxAssertAudit && !matches) {
        const expected = typeof want === 'number' ? `exactly ${want}` : `one of ${want.join(', ')}`;
        throw new Error(`${label}: expected ${expected} audit row(s), got ${got}`);
      }
      // Parsing the response strips fields the contract does not name.
      return spec.response.parse(out);
    },
  });
}
