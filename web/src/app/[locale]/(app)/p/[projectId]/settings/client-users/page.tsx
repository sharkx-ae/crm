import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SettingsHeader } from '../../../../../../../components/settings/settings-shell.tsx';
import { ClientUsersList } from '../../../../../../../components/users/client-users-list.tsx';
import { InviteUser } from '../../../../../../../components/users/invite-user.tsx';
import { can } from '../../../../../../../contracts/session.ts';
import { isUuid } from '../../../../../../../lib/constants.ts';
import { getProject } from '../../../../../../../lib/data/projects.ts';
import { getUsers } from '../../../../../../../lib/data/users.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Client users (F10a S2, staff): one client's users. Invite, Resend, Disable, Enable and Delete go
// through the F1c actions, which check can('clientuser.manage') and write the audit rows; a client user never reaches this page.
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

  const invited = users.filter((u) => u.status === 'invited').length;
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader
        title={t('title')}
        help={t('help')}
        action={
          can(me, 'clientuser.manage', projectId) ? (
            <InviteUser
              kind="client"
              projectId={projectId}
              label={t('invite')}
              title={t('inviteTitle')}
              description={t('inviteDescription', { name: project.name })}
            />
          ) : null
        }
      />
      {users.length > 0 ? (
        <p className="m-0 text-label text-role-ink-muted">
          {t('countLine', { n: users.length, invited })}
        </p>
      ) : null}
      <ClientUsersList projectId={projectId} users={users} />
    </div>
  );
}
