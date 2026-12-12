import { setRequestLocale } from 'next-intl/server';
import { AuditScreen } from '../../../../components/audit/audit-screen.tsx';
import { ScopedMessages } from '../../../../components/i18n/scoped-messages.tsx';
import { AGENCY_ZONE, auditZone, parseAuditAddress } from '../../../../lib/audit-url.ts';
import { getAudit } from '../../../../lib/data/audit.ts';
import { getProjectOptions } from '../../../../lib/data/projects.ts';
import { getUsers } from '../../../../lib/data/users.ts';
import { guardRoute } from '../../../../lib/nav/guard.ts';

// Audit log (F1e): super admin only. A manager or a client user gets the in-shell not-found page.
// The address holds the filters (?userId&action&projectId&from&to&cursor). Nothing here is cached.
export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await guardRoute('audit');
  const filters = parseAuditAddress(await searchParams);

  // Parallelize all independent fetches; when no projectId is selected, getAudit uses AGENCY_ZONE immediately.
  const [projects, managers, clientUsers, agencyAudit] = await Promise.all([
    getProjectOptions(),
    getUsers({ kind: 'manager' }),
    filters.projectId
      ? getUsers({ kind: 'client', projectId: filters.projectId })
      : Promise.resolve([]),
    filters.projectId ? Promise.resolve(null) : getAudit(filters, AGENCY_ZONE),
  ]);
  const timeZone = auditZone(filters.projectId, projects);
  const data = agencyAudit ?? (await getAudit(filters, timeZone));

  // Names only. Emails from the user list never reach the screen.
  const people = dedupe([
    { id: me.userId, name: me.name },
    ...managers.map((user) => ({ id: user.id, name: user.name })),
    ...clientUsers.map((user) => ({ id: user.id, name: user.name })),
  ]);

  return (
    <ScopedMessages modules={['audit', 'projects']}>
      <div className="flex min-h-0 flex-1 flex-col">
        <AuditScreen
          data={data}
          filters={filters}
          timeZone={timeZone}
          people={people}
          clients={projects.map((project) => ({
            id: project.id,
            name: project.name,
            timezone: project.timezone,
          }))}
        />
      </div>
    </ScopedMessages>
  );
}

function dedupe(people: { id: string; name: string }[]): { id: string; name: string }[] {
  const seen = new Set<string>();
  const out: { id: string; name: string }[] = [];
  for (const person of people) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    out.push(person);
  }
  return out;
}
