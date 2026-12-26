import { asc, eq, inArray, sql } from 'drizzle-orm';
import type {
  ProjectDetail,
  ProjectFaviconResponse,
  ProjectOption,
} from '../../contracts/projects.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { withTenant } from '../../lib/tenant/index.ts';
import { colorFor } from './colors.ts';
import { toDailyHours } from './hours.ts';
import { projects } from './schema.ts';

// Named columns only: the icon bytes (`favicon`) are never selected by a list or a detail query (R5).
export const optionColumns = {
  id: projects.id,
  name: projects.name,
  city: projects.city,
  industry: projects.industry,
  color: projects.color,
  timezone: projects.timezone,
  hasFavicon: sql<boolean>`(${projects.favicon} is not null)`,
  faviconAt: projects.faviconAt,
};
export const detailColumns = {
  ...optionColumns,
  businessHours: projects.businessHours,
  website: projects.website,
  businessType: projects.businessType,
};

type OptionRow = {
  id: string;
  name: string;
  city: string | null;
  industry: string | null;
  color: string | null;
  timezone: string;
  hasFavicon: boolean;
  faviconAt: Date | null;
};
export const toOption = (r: OptionRow): ProjectOption => ({
  ...r,
  color: colorFor(r.id, r.color),
  faviconAt: r.faviconAt ? r.faviconAt.toISOString() : null,
});

type DetailRow = OptionRow & {
  businessHours: typeof projects.$inferSelect.businessHours;
  website: string | null;
  businessType: ProjectDetail['businessType'];
};
export function toDetail(row: DetailRow): ProjectDetail {
  const { businessHours, website, businessType, ...option } = row;
  return {
    ...toOption(option),
    businessHours: toDailyHours(businessHours),
    website,
    businessType,
  };
}

/** Project switcher rows: staff see every client, a client user only its own (RLS, and filtered here as well). */
export async function listProjectOptions(session: ResolvedSession): Promise<ProjectOption[]> {
  if (session.role === 'client' && session.projectIds.length === 0) return [];
  const rows = await withTenant(session, (tx) => {
    const q = tx.select(optionColumns).from(projects);
    const scoped =
      session.role === 'client' ? q.where(inArray(projects.id, session.projectIds)) : q;
    return scoped.orderBy(asc(sql`lower(${projects.name})`));
  });
  return rows.map(toOption);
}

/** One client. Unknown, or not the caller's: NOT_FOUND for every role, so the answer never reveals that it exists. */
export async function getProjectDetail(
  session: ResolvedSession,
  projectId: string,
): Promise<ProjectDetail> {
  if (session.role === 'client' && !session.projectIds.includes(projectId)) {
    throw new AppError('NOT_FOUND');
  }
  const [row] = await withTenant(session, (tx) =>
    tx.select(detailColumns).from(projects).where(eq(projects.id, projectId)),
  );
  if (!row) throw new AppError('NOT_FOUND');
  return toDetail(row);
}

/** The stored icon (R5). No client, or a client with no icon: NOT_FOUND. Another client's id is NOT_FOUND for a client user. */
export async function getProjectFavicon(
  session: ResolvedSession,
  projectId: string,
): Promise<ProjectFaviconResponse> {
  if (session.role === 'client' && !session.projectIds.includes(projectId)) {
    throw new AppError('NOT_FOUND');
  }
  const [row] = await withTenant(session, (tx) =>
    tx
      .select({ bytes: projects.favicon, type: projects.faviconType })
      .from(projects)
      .where(eq(projects.id, projectId)),
  );
  if (!row?.bytes || row.bytes.length === 0 || !row.type) throw new AppError('NOT_FOUND');
  return {
    mediaType: row.type as ProjectFaviconResponse['mediaType'],
    bytes: Buffer.from(row.bytes).toString('base64'),
  };
}
