import { useRouter } from 'expo-router';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import type { HealthState } from '../contracts/common.ts';
import type { HubPlatform } from '../contracts/hub.ts';
import { integrationsStore, useIntegrations } from '../lib/data/integrations-store.ts';
import { t } from '../lib/i18n/index.ts';
import { NO_CONNECTION_FILTER, ORDER } from '../lib/integrations/cards.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useProject } from '../lib/session/project-context.tsx';

const STATUSES: readonly HealthState[] = [
  'connected',
  'needs_attention',
  'broken',
  'not_connected',
];

// Filters of the staff Connections list (M16 S1): client project, connector and health, each one choice or "All".
function FiltersSheet() {
  const router = useRouter();
  const { filter } = useIntegrations();
  const project = useProject();
  const projects = project.status === 'ready' ? project.options : [];
  const set = (patch: Partial<typeof filter>) =>
    integrationsStore.setFilter({ ...filter, ...patch });
  return (
    <SheetContent
      title={t('integrations.connections.filters')}
      footer={
        <>
          <Button
            variant="primary"
            label={t('integrations.connections.show')}
            onPress={() => router.back()}
          />
          <Button
            label={t('integrations.connections.clear')}
            onPress={() => integrationsStore.setFilter(NO_CONNECTION_FILTER)}
          />
        </>
      }
    >
      <Text variant="bodyStrong">{t('integrations.connections.projectFilter')}</Text>
      <OptionRow
        title={t('integrations.connections.allClients')}
        selected={!filter.projectId}
        onPress={() => set({ projectId: null })}
      />
      {projects.map((p) => (
        <OptionRow
          key={p.id}
          title={p.name}
          selected={filter.projectId === p.id}
          onPress={() => set({ projectId: p.id })}
        />
      ))}
      <Text variant="bodyStrong">{t('integrations.connections.connectorFilter')}</Text>
      <OptionRow
        title={t('integrations.connections.allConnectors')}
        selected={!filter.platform}
        onPress={() => set({ platform: null })}
      />
      {ORDER.map((p: HubPlatform) => (
        <OptionRow
          key={p}
          title={t(`integrations.platform.${p}`)}
          selected={filter.platform === p}
          onPress={() => set({ platform: p })}
        />
      ))}
      <Text variant="bodyStrong">{t('integrations.connections.statusFilter')}</Text>
      <OptionRow
        title={t('integrations.connections.allStatuses')}
        selected={!filter.status}
        onPress={() => set({ status: null })}
      />
      {STATUSES.map((s) => (
        <OptionRow
          key={s}
          title={t(`integrations.health.${s}`)}
          selected={filter.status === s}
          onPress={() => set({ status: s })}
        />
      ))}
    </SheetContent>
  );
}

export default function ConnectionsFilters() {
  return (
    <RequireRoute path="/connections">
      <FiltersSheet />
    </RequireRoute>
  );
}
