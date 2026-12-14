import { useRouter } from 'expo-router';
import { EmptyState } from '../components/states/empty-state.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { t } from '../lib/i18n/index.ts';

export default function NotFound() {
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
