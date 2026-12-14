import { StyleSheet, View } from 'react-native';
import type { LeadStatus } from '../../contracts/common.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

// Status chips keep a dot AND text (brand): New Mist, MQL Blue, SQL Violet, Not qualified Ember.
export const statusColor: Record<LeadStatus, string> = {
  new: colors.yan.mist,
  mql: colors.yan.blue,
  sql: colors.yan.violet,
  not_qualified: colors.yan.ember,
};

export function StatusLabel({ status }: { status: LeadStatus }) {
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: statusColor[status] }]} />
      <Text numberOfLines={1}>{t(`leads.status.${status}`)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
