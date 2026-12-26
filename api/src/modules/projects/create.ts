import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type {
  CreateProjectRequest,
  CreateProjectResponse,
  ProjectDetail,
  UpdateProjectBusinessTypeRequest,
  UpdateProjectDetailsRequest,
  UpdateProjectSettingsRequest,
  UpdateProjectWebsiteRequest,
} from '../../contracts/projects.ts';
import { can } from '../../contracts/session.ts';
import { AppError, reportError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withSystem, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf, chargeInviteLimits, inviteUserTx } from '../auth/index.ts';
import { ensureDefaultMappings } from '../conversion/index.ts';
import { qualificationSettings } from '../leads/schema.ts';
import { pipelineStages } from '../pipeline/schema.ts';
import { PROJECT_COLORS } from './colors.ts';
import { type FaviconDeps, fetchFavicon, storeFaviconInBackground } from './favicon.ts';
import { DEFAULT_BUSINESS_HOURS, projects } from './schema.ts';
import { detailColumns, toDetail } from './service.ts';

// Create client (F2b S2) and client settings (F2b S4).

export const DEFAULT_STAGES = ['New', 'Contacted', 'Qualified', 'Visit booked', 'Won', 'Lost'];
const ZONE_BY_CITY: Record<CreateProjectRequest['city'], string> = {
  Dubai: 'Asia/Dubai',
  'Abu Dhabi': 'Asia/Dubai',
  Morocco: 'Africa/Casablanca',
};

/** "lina.haddad@clinic.ae" → "Lina Haddad" (D3: the modal asks only for the email). Never empty. */
export function nameFromEmail(email: string): string {
  // A "+tag" is a mailbox filter, not part of the name: "omar+crm@x.ae" → "Omar".
  const local = (email.split('@')[0] ?? '').split('+')[0] ?? '';
  const words = local
    .split(/[._-]+/)
    .map((w) => w.replace(/\d+/g, ''))
    .filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase() + w.slice(1).toLocaleLowerCase());
  return words.join(' ') || local || email;
}

type PgError = { code?: string; constraint?: string; cause?: PgError };

/** The Postgres unique violation behind `err` (drizzle wraps it in `cause`), or null. */
const uniqueViolation = (err: unknown): PgError | null => {
  const e = err as PgError | null;
  if (e?.code === '23505') return e;
  if (e?.cause?.code === '23505') return e.cause;
  return null;
};
const CONFLICT_FIELD: Record<string, 'name' | 'email'> = {
  projects_name_lower_idx: 'name',
  users_email_unique: 'email',
};

/**
 * One transaction: the project (zone from the city, default hours, a token colour), the six default stages, the
 * qualification settings and the default conversion mappings. When `firstUser` is present, the same transaction
 * invites that person. Any failure leaves nothing behind; the invite email goes out only after the commit.
 * Audit: project.created, plus user.invited only when an invite is made (the route declares { counts: [1, 2] }).
 */
export async function createProject(
  session: ResolvedSession,
  input: CreateProjectRequest,
  o: { appUrl: string; now?: Date; faviconDeps?: Partial<FaviconDeps> },
): Promise<CreateProjectResponse> {
  // F15e-08 / R1-07: defense-in-depth authorisation check inside the service.
  if (!can(session, 'project.create')) throw new AppError('FORBIDDEN');
  const projectId = randomUUID();
  const firstUser = input.firstUser;
  const inviteInput = firstUser
    ? {
        kind: 'client' as const,
        projectId,
        email: firstUser.email,
        name: firstUser.name?.trim() || nameFromEmail(firstUser.email),
      }
    : null;
  // Charge invite limits before opening the project transaction (no nested pool connections).
  // No first user: nothing is charged and no invite email is sent.
  if (inviteInput) await chargeInviteLimits(session, inviteInput, o.now);
  let deliver: () => Promise<void> = async () => {};
  let firstUserStatus: CreateProjectResponse['firstUserStatus'];
  try {
    await withSystem(projectId, async (tx) => {
      const [taken] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(sql`lower(${projects.name}) = lower(${input.name})`);
      if (taken) throw new AppError('CONFLICT', { details: { field: 'name' } });

      const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(projects);
      await tx.insert(projects).values({
        id: projectId,
        name: input.name,
        city: input.city,
        industry: input.industry,
        timezone: ZONE_BY_CITY[input.city],
        businessHours: DEFAULT_BUSINESS_HOURS,
        color: PROJECT_COLORS[n % PROJECT_COLORS.length],
        website: input.website ?? null,
        businessType: input.businessType ?? 'b2c',
        createdBy: session.userId,
      });
      await tx
        .insert(pipelineStages)
        .values(DEFAULT_STAGES.map((name, i) => ({ projectId, name, position: i + 1 })));
      await tx.insert(qualificationSettings).values({ projectId });
      await ensureDefaultMappings(tx, projectId); // F11b: what is sent to Meta and Google per status
      await audit(tx, {
        actor: actorOf(session),
        action: 'project.created',
        projectId,
        entity: 'project',
        entityId: projectId,
        meta: { city: input.city, businessType: input.businessType ?? 'b2c' },
      });

      if (inviteInput) {
        const invited = await inviteUserTx(tx, session, inviteInput, o);
        deliver = invited.deliver;
        firstUserStatus = invited.user.status;
      }
    });
  } catch (err) {
    // The unique indexes are the backstop for two creates racing on one name (or one email).
    const field = CONFLICT_FIELD[uniqueViolation(err)?.constraint ?? ''];
    if (field) throw new AppError('CONFLICT', { details: { field } });
    throw err;
  }
  // When an invite was made, a failed send must not answer an error, or a retry would hit "name taken" with the
  // invite never sent. Report it instead; inviting the same email again reissues the link. No first user: no-op.
  try {
    await deliver();
  } catch (err) {
    await reportError({
      source: 'api',
      fingerprint: 'api:/projects:invite_delivery',
      message: 'client created but the first invite email failed',
      context: { projectId, errorName: err instanceof Error ? err.name : 'unknown' },
    });
  }
  // R5: the icon is read after the commit and not awaited; a failure leaves the initials and never undoes the client.
  if (input.website) storeFaviconInBackground(projectId, input.website, o.faviconDeps);
  return { projectId, ...(firstUserStatus && { firstUserStatus }) };
}

/** Time zone and seven per-day windows (F2b S4). Applies to future timers only (F12 reads it). */
export async function updateProjectSettings(
  session: ResolvedSession,
  projectId: string,
  input: UpdateProjectSettingsRequest,
): Promise<ProjectDetail> {
  if (input.projectId !== projectId) throw new AppError('NOT_FOUND');
  return withTenant(session, async (tx) => {
    const days = [...input.businessHours].sort((a, b) => a.day - b.day);
    const [row] = await tx
      .update(projects)
      .set({ timezone: input.timezone, businessHours: days, updatedAt: new Date() })
      .where(eq(projects.id, projectId))
      .returning(detailColumns);
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'project.updated',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { timezone: input.timezone, openDays: days.filter((d) => d.open).length },
    });
    return toDetail(row);
  });
}

/**
 * R5: set, change or clear the client's website (staff). Setting waits for the icon read (4 s budget) so the answer
 * says whether the icon was stored; clearing touches no network. A site whose icon cannot be read is still saved.
 */
export async function updateProjectWebsite(
  session: ResolvedSession,
  projectId: string,
  input: UpdateProjectWebsiteRequest,
  o: { faviconDeps?: Partial<FaviconDeps> } = {},
): Promise<ProjectDetail> {
  if (input.projectId !== projectId) throw new AppError('NOT_FOUND');
  if (!can(session, 'project.update', projectId)) throw new AppError('FORBIDDEN');
  const website = input.website;
  const icon = website
    ? await fetchFavicon(website, { deps: o.faviconDeps, budgetMs: 4000 })
    : null;
  return withTenant(session, async (tx) => {
    const [row] = await tx
      .update(projects)
      .set({
        website,
        favicon: icon?.bytes ?? null,
        faviconType: icon?.type ?? null,
        faviconAt: icon ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning(detailColumns);
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'project.updated',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { website: website !== null },
    });
    return toDetail(row);
  });
}

/** R16: B2B or B2C (staff). Contacts groups people by company for a B2B client; no contact or lead is changed. */
export async function updateProjectBusinessType(
  session: ResolvedSession,
  projectId: string,
  input: UpdateProjectBusinessTypeRequest,
): Promise<ProjectDetail> {
  if (input.projectId !== projectId) throw new AppError('NOT_FOUND');
  if (!can(session, 'project.update', projectId)) throw new AppError('FORBIDDEN');
  return withTenant(session, async (tx) => {
    const [row] = await tx
      .update(projects)
      .set({ businessType: input.businessType, updatedAt: new Date() })
      .where(eq(projects.id, projectId))
      .returning(detailColumns);
    if (!row) throw new AppError('NOT_FOUND');
    await audit(tx, {
      actor: actorOf(session),
      action: 'project.updated',
      projectId,
      entity: 'project',
      entityId: projectId,
      meta: { businessType: input.businessType },
    });
    return toDetail(row);
  });
}

/** Name, city and industry of a client (staff). The time zone, hours and website are saved by their own forms. */
export async function updateProjectDetails(
  session: ResolvedSession,
  projectId: string,
  input: UpdateProjectDetailsRequest,
): Promise<ProjectDetail> {
  if (input.projectId !== projectId) throw new AppError('NOT_FOUND');
  if (!can(session, 'project.update', projectId)) throw new AppError('FORBIDDEN');
  try {
    return await withTenant(session, async (tx) => {
      const [row] = await tx
        .update(projects)
        .set({
          name: input.name,
          city: input.city,
          industry: input.industry,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId))
        .returning(detailColumns);
      if (!row) throw new AppError('NOT_FOUND');
      await audit(tx, {
        actor: actorOf(session),
        action: 'project.updated',
        projectId,
        entity: 'project',
        entityId: projectId,
        meta: { details: true, city: input.city },
      });
      return toDetail(row);
    });
  } catch (err) {
    // The unique index on lower(name) is the backstop for a name another client already has.
    if (uniqueViolation(err)?.constraint === 'projects_name_lower_idx') {
      throw new AppError('CONFLICT', { details: { field: 'name' } });
    }
    throw err;
  }
}
