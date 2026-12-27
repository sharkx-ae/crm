import { useRouter } from 'expo-router';
import { t } from '../../lib/i18n/index.ts';
import { EmptyState } from '../states/empty-state.tsx';
import { Screen } from './screen.tsx';

/** One answer for a link that leads nowhere and for a screen this person may not open. */
export function NotFoundScreen() {
  const router = useRouter();
  return (
    <Screen>
      <EmptyState
        icon="info"
        title={t('shell.notFound.title')}
        body={t('common.appName')}
        actionLabel={t('shell.notFound.action')}
        onAction={() => router.replace('/')}
      />
    </Screen>
  );
}
