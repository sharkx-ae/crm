import { type Href, Stack, useRouter } from 'expo-router';
import { ProjectGate } from '../../components/integrations/project-gate.tsx';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { ListCard, ListRow } from '../../components/ui/list-row.tsx';
import { t } from '../../lib/i18n/index.ts';
import { mayOpen } from '../../lib/nav/menu.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { SETTINGS } from '../../lib/nav/settings-rows.ts';
import { useAccess } from '../../lib/nav/use-access.ts';
import { useOffline } from '../../lib/net/use-offline.ts';

// Settings of the chosen client project (M17): the web's tabs as a list, each one its own screen.
export default function SettingsRoute() {
  return (
    <RequireRoute path="/settings">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('projectSettings.title')} /> }}
      />
      <ProjectGate>{() => <SettingsList />}</ProjectGate>
    </RequireRoute>
  );
}

function SettingsList() {
  const router = useRouter();
  const offline = useOffline();
  const { me, projectId } = useAccess();
  const rows = SETTINGS.filter((row) => mayOpen(me, row.path, projectId));
  return (
    <Screen edges={['bottom']} header={offline ? <OfflineNotice /> : undefined}>
      <ListCard>
        {rows.map((row, i) => (
          <ListRow
            key={row.key}
            first={i === 0}
            icon={row.icon}
            title={t(`projectSettings.row.${row.key}`)}
            {...(row.hint ? { hint: t(row.hint) } : {})}
            onPress={() => router.push(row.path as Href)}
          />
        ))}
      </ListCard>
    </Screen>
  );
}
