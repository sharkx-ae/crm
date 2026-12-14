import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Card } from '../../../../../../../components/ui/card.tsx';
import { InviteUser } from '../../../../../../../components/users/invite-user.tsx';
import { UsersTable } from '../../../../../../../components/users/users-table.tsx';
import { can } from '../../../../../../../contracts/session.ts';
import { isUuid } from '../../../../../../../lib/constants.ts';
import { getProject } from '../../../../../../../lib/data/projects.ts';
import { getUsers } from '../../../../../../../lib/data/users.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Client users (F10a S2, staff): one client's users. Invite, Disable and Enable go through Alex's
// F1c actions, which check can('clientuser.manage') and write the audit rows; a client user never reaches this page.
export default async function ClientUsersPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  if (!isUuid(projectId)) notFound();
  const me = await guardRoute('settings', projectId);
  const [project, t, users] = await Promise.all([
    getProject(projectId),
    getTranslations('team.clientUsers'),
    getUsers({ kind: 'client', projectId }),
  ]);
  if (!project) notFound();

  return (
    <Card flush fill>
      <div className="flex flex-none flex-wrap items-start justify-between gap-3 ps-4 pe-4 pt-4 pb-3 rail:ps-6 rail:pe-6 rail:pt-5">
        <div>
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="text-label text-role-ink-muted">{t('help')}</p>
        </div>
        {can(me, 'clientuser.manage', projectId) ? (
          <InviteUser
            kind="client"
            projectId={projectId}
            label={t('invite')}
            title={t('inviteTitle')}
            description={t('inviteDescription', { name: project.name })}
          />
        ) : null}
      </div>
      {users.length === 0 ? (
        <p className="ps-4 pe-4 pb-3 text-label text-role-ink-muted rail:ps-6 rail:pe-6">
          {t('noneYet')}
        </p>
      ) : null}
      <UsersTable users={users} emptyText={t('empty')} tone="soft" />
    </Card>
  );
}
