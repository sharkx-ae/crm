import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { NotFoundScreen } from '../../components/layout/not-found.tsx';
import { type Action, can } from '../../contracts/session.ts';
import { t } from '../i18n/index.ts';
import { RequireSession } from '../session/require-session.tsx';
import { useAccess } from './use-access.ts';

/**
 * The screens that edit or delete a lead (M24 S8) have no row in the Menu: who `can` not do it in that client project
 * (a client user) gets the not-found screen, also by a link. The api refuses them anyway.
 */
export function RequireLead({
  action,
  projectId,
  children,
}: {
  action: Action;
  /** The lead's client project; without one, the open one. */
  projectId?: string;
  children: ReactNode;
}) {
  return (
    <RequireSession>
      <Guard action={action} projectId={projectId}>
        {children}
      </Guard>
    </RequireSession>
  );
}

function Guard({
  action,
  projectId,
  children,
}: {
  action: Action;
  projectId?: string;
  children: ReactNode;
}) {
  const access = useAccess();
  if (can(access.me, action, projectId ?? access.projectId ?? access.me.projectIds[0]))
    return children;
  return (
    <>
      <Stack.Screen options={{ title: t('common.appName'), headerTitle: undefined }} />
      <NotFoundScreen />
    </>
  );
}
