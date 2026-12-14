import { TabHeader } from '../../components/layout/tab-header.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { t } from '../../lib/i18n/index.ts';

// M1 shell: the title and one empty state. The real content arrives with its own spec (M3 leads, M5 the rest).
export default function LeadsTab() {
  return (
    <Screen>
      <TabHeader title={t('shell.tabs.leads')} />
      <EmptyState
        icon="leads"
        title={t('shell.screens.leads.emptyTitle')}
        body={t('shell.screens.leads.emptyBody')}
      />
    </Screen>
  );
}
