import { Stack } from 'expo-router';
import { UserList } from '../components/users/user-list.tsx';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';

// The SHARKX managers (M19 S2), super admin only. It does not follow the chosen client project.
export default function TeamRoute() {
  return (
    <RequireRoute path="/team">
      <Stack.Screen options={{ title: t('users.team.title') }} />
      <UserList projectId={null} />
    </RequireRoute>
  );
}
