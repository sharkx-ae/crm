import { eq } from 'drizzle-orm';
import type { QualificationSettings } from '../../contracts/qualification.ts';
import { AppError } from '../../lib/errors/index.ts';
import type { ResolvedSession } from '../../lib/http/route.ts';
import { type Tx, withTenant } from '../../lib/tenant/index.ts';
import { audit } from '../audit/index.ts';
import { actorOf } from '../auth/actor.ts';
import { projects } from '../projects/schema.ts';
import { assertCan } from './access.ts';
import { qualificationSettings } from './schema.ts';

// A client's MQL/SQL definitions and "Not qualified" reasons (F4b D5; the settings screen is F10b).

/** The column default of qualification_settings.reasons, for a client with no row (a test holds the two equal). */
export const DEFAULT_REASONS = [
  'No budget',
  'Wrong location',
  'Not interested',
  'Unreachable',
  'Duplicate',
];

export type Qualification = { mqlDefinition: string; sqlDefinition: string; reasons: string[] };

export async function qualificationOf(tx: Tx, projectId: string): Promise<Qualification> {
  const [row] = await tx
    .select({
      mqlDefinition: qualificationSettings.mqlDefinition,
      sqlDefinition: qualificationSettings.sqlDefinition,
      reasons: qualificationSettings.reasons,
    })
    .from(qualificationSettings)
    .where(eq(qualificationSettings.projectId, projectId));
  return row ?? { mqlDefinition: '', sqlDefinition: '', reasons: [...DEFAULT_REASONS] };
}

/** A staff session passes can() for any project id, so an unknown one must end as 404 here, not as a foreign-key error. */
async function assertProject(tx: Tx, projectId: string): Promise<void> {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!row) throw new AppError('NOT_FOUND');
}

/** Settings → Lead qualification (F10b). Staff only: `qualification.manage`, checked here and on the route. */
export async function getQualification(
  session: ResolvedSession,
  projectId: string,
): Promise<QualificationSettings> {
  assertCan(session, 'qualification.manage', projectId);
  return withTenant(session, async (tx) => {
    await assertProject(tx, projectId);
    return qualificationOf(tx, projectId);
  });
}

/**
 * Upsert the project's settings and write exactly one audit row. The row records counts and which fields changed,
 * never the text of a definition or a reason.
 */
export async function saveQualification(
  session: ResolvedSession,
  projectId: string,
  input: QualificationSettings,
): Promise<QualificationSettings> {
  assertCan(session, 'qualification.manage', projectId);
  return withTenant(session, async (tx) => {
    await assertProject(tx, projectId);
    const before = await qualificationOf(tx, projectId);
    const values = {
      mqlDefinition: input.mqlDefinition,
      sqlDefinition: input.sqlDefinition,
      reasons: input.reasons,
    };
    await tx
      .insert(qualificationSettings)
      .values({ projectId, ...values })
      .onConflictDoUpdate({ target: qualificationSettings.projectId, set: values });
    const changed: string[] = [];
    if (before.mqlDefinition !== input.mqlDefinition) changed.push('mqlDefinition');
    if (before.sqlDefinition !== input.sqlDefinition) changed.push('sqlDefinition');
    if (before.reasons.join('\n') !== input.reasons.join('\n')) changed.push('reasons');
    await audit(tx, {
      actor: actorOf(session),
      action: 'qualification.saved',
      projectId,
      entity: 'qualification_settings',
      entityId: projectId,
      meta: {
        changed,
        reasonCount: input.reasons.length,
        mqlLength: input.mqlDefinition.length,
        sqlLength: input.sqlDefinition.length,
      },
    });
    return values;
  });
}
