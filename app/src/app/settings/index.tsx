import { type Href, Stack, useRouter } from 'expo-router';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { AppSettings } from '../../components/settings/app-card.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { ListCard, ListRow } from '../../components/ui/list-row.tsx';
import { Section } from '../../components/ui/section.tsx';
import { t } from '../../lib/i18n/index.ts';
import { mayOpen } from '../../lib/nav/menu.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { SETTINGS } from '../../lib/nav/settings-rows.ts';
import { useAccess } from '../../lib/nav/use-access.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';

// Settings (M24 S4): for everyone, the App group (theme, time zone, last updated); for staff with a client project also
// that project's five screens (M17): the web's tabs as a list. A client user sees only the App group.
export default function SettingsRoute() {
  return (
    <RequireRoute path="/settings">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('projectSettings.title')} /> }}
      />
      <SettingsList />
    </RequireRoute>
  );
}

function SettingsList() {
  const router = useRouter();
  const offline = useOffline();
  const project = useProject();
  const { me, projectId } = useAccess();
  const open = project.status === 'ready' ? project.project : null;
  // The five screens are about one client project, so there is no group without one.
  const rows = open ? SETTINGS.filter((row) => mayOpen(me, row.path, projectId)) : [];
  return (
    <Screen edges={['bottom']} header={offline ? <OfflineNotice /> : undefined}>
      <AppSettings />
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : null}
      {open && rows.length > 0 ? (
        <Section title={open.name}>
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
        </Section>
      ) : null}
    </Screen>
  );
}
