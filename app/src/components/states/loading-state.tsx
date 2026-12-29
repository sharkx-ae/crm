import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { Card } from '../ui/card.tsx';
import { Skeleton } from '../ui/skeleton.tsx';

// Skeleton rows, never a spinner over the whole screen (M0d). One announcement for screen readers.
export function LoadingState({ rows = 4 }: { rows?: number }) {
  return (
    <View
      accessible
      accessibilityLabel={t('states.loading')}
      accessibilityLiveRegion="polite"
      style={styles.list}
    >
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
        <Card key={i} style={styles.row}>
          <Skeleton width="55%" height={18} />
          <Skeleton width="85%" height={14} />
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ list: { gap: space[3] }, row: { gap: space[2] } });
