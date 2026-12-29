import { Stack } from 'expo-router';
import { ProjectGate } from '../../components/integrations/project-gate.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { UserList } from '../../components/users/user-list.tsx';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';

// Who can sign in to this client project (M17 S1).
export default function ClientUsersRoute() {
  return (
    <RequireRoute path="/settings/client-users">
      <Stack.Screen options={{ headerTitle: () => <ProjectTitle title={t('users.title')} /> }} />
      <ProjectGate>{(projectId) => <UserList key={projectId} projectId={projectId} />}</ProjectGate>
    </RequireRoute>
  );
}
