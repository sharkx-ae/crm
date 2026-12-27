import { useLocalSearchParams, useRouter } from 'expo-router';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { ListCard, ListRow } from '../components/ui/list-row.tsx';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useProject } from '../lib/session/project-context.tsx';

// What can be done with one client project (M19 S1). Deleting stays on the web (decided 2026-12-27).
function ActionsSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const project = useProject();
  if (project.status !== 'ready') return null;
  const name = project.options.find((o) => o.id === id)?.name;
  return (
    <SheetContent
      title={name ?? t('clients.gone')}
      compact
      footer={<Button label={t('common.cancel')} onPress={() => router.back()} />}
    >
      {name ? (
        <ListCard>
          <ListRow
            first
            action
            icon="overview"
            title={t('clients.actions.open')}
            onPress={() => {
              project.select(id);
              router.dismissTo('/overview');
            }}
          />
          <ListRow
            action
            icon="edit"
            title={t('clients.actions.edit')}
            onPress={() => router.replace({ pathname: '/client-edit', params: { id } })}
          />
        </ListCard>
      ) : null}
    </SheetContent>
  );
}

export default function ClientActions() {
  return (
    <RequireRoute path="/clients">
      <ActionsSheet />
    </RequireRoute>
  );
}
