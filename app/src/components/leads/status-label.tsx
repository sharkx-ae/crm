import { StyleSheet, View } from 'react-native';
import type { LeadStatus } from '../../contracts/common.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { type Colors, space, statusPill } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

// Status chips keep a dot AND text (brand): New Mist, MQL Blue, SQL Violet, Not qualified Ember. The stage snapshot
// draws with these, so they stay as they are (M10 S4).
export const statusColors = (colors: Colors): Record<LeadStatus, string> => ({
  new: colors.neutral,
  mql: colors.yan.blue,
  sql: colors.yan.violet,
  not_qualified: colors.yan.ember,
});

// The pill (M10 S4): rounded, ink text and a dot, never colour alone. It has its own colours, so New and MQL are both
// blue-dotted but one is filled with `raised` and the other outlined and tinted. In Light, `raised` is the page colour,
// so New has a hairline edge there.
const pills = (
  colors: Colors,
): Record<LeadStatus, { fill: string; border: string | null; dot: string }> => ({
  new: { fill: colors.raised, border: colors.pillEdge, dot: colors.yan.blue },
  mql: { fill: statusPill.mqlFill, border: colors.yan.blue, dot: colors.yan.blue },
  sql: { fill: statusPill.sqlFill, border: colors.yan.violet, dot: colors.yan.violet },
  not_qualified: { fill: 'transparent', border: colors.danger, dot: colors.danger },
});

export function StatusLabel({ status }: { status: LeadStatus }) {
  const { colors } = useTheme();
  const tone = pills(colors)[status];
  const large = useLargeText();
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: tone.fill },
        tone.border ? { borderWidth: 1, borderColor: tone.border } : null,
      ]}
    >
      <View style={[styles.dot, { backgroundColor: tone.dot }]} />
      {/* With large text the words wrap inside the pill, so "Not qualified" is never cut (M24 S2). */}
      <Text numberOfLines={large ? undefined : 1} style={styles.text}>
        {t(`leads.status.${status}`)}
      </Text>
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
  text: { flexShrink: 1 },
});
