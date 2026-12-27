import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { NotFoundScreen } from '../../components/layout/not-found.tsx';
import { t } from '../i18n/index.ts';
import { RequireSession } from '../session/require-session.tsx';
import { mayOpen } from './menu.ts';
import { useAccess } from './use-access.ts';

/**
 * Wraps every screen opened from the Menu (use it instead of RequireSession): a person without the row gets the app's
 * not-found screen, also by a link. `path` is the row's path; a detail screen passes the path of its list.
 */
export function RequireRoute({ path, children }: { path: string; children: ReactNode }) {
  return (
    <RequireSession>
      <Guard path={path}>{children}</Guard>
    </RequireSession>
  );
}

function Guard({ path, children }: { path: string; children: ReactNode }) {
  const { me, projectId } = useAccess();
  if (mayOpen(me, path, projectId)) return children;
  return (
    <>
      <Stack.Screen options={{ title: t('common.appName'), headerTitle: undefined }} />
      <NotFoundScreen />
    </>
  );
}
