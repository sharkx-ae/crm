import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { type Action, can, type Session } from '../../contracts/session.ts';
import { getContext } from '../context/index.ts';
import { AppError } from '../errors/index.ts';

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
   * Every mutating route declares how many audit rows its handler writes: exactly one ('one'), none ('none'), or a
   * fixed number when one request is several audited mutations (e.g. create client = project.created + user.invited).
   */
  audit?: AuditDeclaration;
};

export type AuditDeclaration = 'one' | 'none' | { count: number };

/** Rows a route promises to write, or null when it promises none. */
export function expectedAuditRows(audit: AuditDeclaration | undefined): number | null {
  if (audit === 'one') return 1;
  if (audit && typeof audit === 'object') return audit.count;
  return null;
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
    /** True in NODE_ENV=test: audited mutating routes must write exactly one audit row. */
    sharkxAssertAudit: boolean;
  }
  interface FastifyRequest {
    sx: { ip: string; userId?: string };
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
    throw new Error(`${label}: a mutating route must declare audit: 'one' | 'none' | { count }`);
  }
  if (
    typeof spec.audit === 'object' &&
    !(Number.isInteger(spec.audit.count) && spec.audit.count >= 2)
  ) {
    throw new Error(
      `${label}: audit { count } must be a whole number of at least 2 (use 'one' or 'none' otherwise)`,
    );
  }
  routeSpecs.set(label, spec);

  const config: RouteConfig = { sharkx: true, access: spec.access, channel: spec.channel, spec };

  app.route({
    method: spec.method,
    url: spec.url,
    config,
    ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
    handler: async (req, reply) => {
      // 1. who is asking (before anything about the input is revealed)
      let session: ResolvedSession | null = null;
      if (spec.access === 'pending' || spec.access === 'session') {
        const raw = sessionTokenOf(req.headers, spec.channel);
        const resolved = raw ? await app.sessionResolver(raw) : null;
        if (!resolved) throw new AppError('UNAUTHENTICATED');
        if (spec.access === 'session' && resolved.stage !== 'active') {
          throw new AppError('UNAUTHENTICATED', { details: { stage: resolved.stage } });
        }
        session = resolved;
        req.sx.userId = resolved.userId;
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

      // Test mode: a mutating route must have written exactly the audit rows it declared (plan §6.6).
      const want = expectedAuditRows(spec.audit);
      if (want !== null && req.server.sharkxAssertAudit && getContext().auditCount !== want) {
        throw new Error(
          `${label}: expected exactly ${want} audit row(s), got ${getContext().auditCount}`,
        );
      }
      // Parsing the response strips fields the contract does not name.
      return spec.response.parse(out);
    },
  });
}
