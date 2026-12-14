import { useState } from 'react';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { ApiError } from '../lib/api/error.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireSession } from '../lib/session/require-session.tsx';

// Development only (linked from More): the shared states side by side, for a look on a real device.
function StatesDemoScreen() {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <Screen
      edges={['bottom']}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        setTimeout(() => setRefreshing(false), 800);
      }}
    >
      <OfflineNotice />
      <LoadingState rows={2} />
      <EmptyState
        icon="leads"
        title={t('shell.screens.leads.emptyTitle')}
        body={t('shell.screens.leads.emptyBody')}
      />
      <ErrorState
        error={new ApiError('INTERNAL', 0, { kind: 'network' })}
        onRetry={() => undefined}
      />
    </Screen>
  );
}

export default function StatesDemo() {
  return (
    <RequireSession>
      <StatesDemoScreen />
    </RequireSession>
  );
}
