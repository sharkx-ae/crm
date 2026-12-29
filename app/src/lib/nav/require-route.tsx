import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { NotFoundScreen } from '../../components/layout/not-found.tsx';
import type { Action } from '../../contracts/session.ts';
import { can } from '../../contracts/session.ts';
import { t } from '../i18n/index.ts';
import { RequireSession } from '../session/require-session.tsx';
import { mayOpen } from './menu.ts';
import { useAccess } from './use-access.ts';

/**
 * Wraps every screen opened from the Menu (use it instead of RequireSession): a person without the row gets the app's
 * not-found screen, also by a link. `path` is the row's path; a detail screen passes the path of its list,
 * and `action` when it needs more than the list does (creating a client project).
 */
type Props = { path: string; action?: Action; children: ReactNode };

export function RequireRoute({ path, action, children }: Props) {
  return (
    <RequireSession>
      <Guard path={path} action={action}>
        {children}
      </Guard>
    </RequireSession>
  );
}

function Guard({ path, action, children }: Props) {
  const { me, projectId } = useAccess();
  // A client user may do a thing only in a client project, so `can` must hear which one. While the list is still loading it
  // is one of the sign-in's, as `mayOpen` does not refuse then either.
  const where = projectId ?? me.projectIds[0];
  if (mayOpen(me, path, projectId) && (!action || can(me, action, where))) return children;
  return (
    <>
      <Stack.Screen options={{ title: t('common.appName'), headerTitle: undefined }} />
      <NotFoundScreen />
    </>
  );
}
