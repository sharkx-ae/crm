import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { EmptyState } from '../states/empty-state.tsx';
import { Screen } from './screen.tsx';

/** One answer for a link that leads nowhere and for a screen this person may not open. */
export function NotFoundScreen() {
  const router = useRouter();
  return (
    // It also opens inside a sheet, which is as tall as its content: with no height of its own it would have none.
    <View style={styles.page}>
      <Screen>
        <EmptyState
          icon="info"
          title={t('shell.notFound.title')}
          body={t('common.appName')}
          actionLabel={t('shell.notFound.action')}
          onAction={() => router.replace('/')}
        />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, minHeight: 440 } });
