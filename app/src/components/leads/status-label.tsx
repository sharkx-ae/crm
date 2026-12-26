import { StyleSheet, View } from 'react-native';
import type { LeadStatus } from '../../contracts/common.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, space, statusPill } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

// Status chips keep a dot AND text (brand): New Mist, MQL Blue, SQL Violet, Not qualified Ember. The stage snapshot
// draws with these, so they stay as they are (M10 S4).
export const statusColor: Record<LeadStatus, string> = {
  new: colors.yan.mist,
  mql: colors.yan.blue,
  sql: colors.yan.violet,
  not_qualified: colors.yan.ember,
};

// The pill (M10 S4): rounded, ink text and a dot, never colour alone. It has its own colours, so New and MQL are both
// blue-dotted but one is filled with `raised` and the other outlined and tinted.
const PILL: Record<LeadStatus, { fill: string; border: string | null; dot: string }> = {
  new: { fill: colors.raised, border: null, dot: colors.yan.blue },
  mql: { fill: statusPill.mqlFill, border: colors.yan.blue, dot: colors.yan.blue },
  sql: { fill: statusPill.sqlFill, border: colors.yan.violet, dot: colors.yan.violet },
  not_qualified: { fill: 'transparent', border: colors.danger, dot: colors.danger },
};

export function StatusLabel({ status }: { status: LeadStatus }) {
  const tone = PILL[status];
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: tone.fill },
        tone.border ? { borderWidth: 1, borderColor: tone.border } : null,
      ]}
    >
      <View style={[styles.dot, { backgroundColor: tone.dot }]} />
      <Text numberOfLines={1}>{t(`leads.status.${status}`)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // 26 high at the normal text size; it grows with the text size.
  pill: {
    minHeight: 26,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: 2,
    borderRadius: 999,
    flexShrink: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
