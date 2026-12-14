import { TabHeader } from '../../components/layout/tab-header.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { t } from '../../lib/i18n/index.ts';

// M1 shell: the title and one empty state. The real content arrives with its own spec (M3 leads, M5 the rest).
export default function OverviewTab() {
  return (
    <Screen>
      <TabHeader title={t('shell.tabs.overview')} />
      <EmptyState
        icon="overview"
        title={t('shell.screens.overview.emptyTitle')}
        body={t('shell.screens.overview.emptyBody')}
      />
    </Screen>
  );
}
