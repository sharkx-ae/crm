import { StyleSheet, View } from 'react-native';
import type { UserSummary } from '../../contracts/auth.ts';
import { t } from '../../lib/i18n/index.ts';
import { statusLine } from '../../lib/users/view.ts';
import { type Colors, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

const dots = (colors: Colors) => ({
  active: colors.yan.blue,
  invited: colors.accent,
  disabled: colors.inkFaint,
  expired: colors.danger,
});

/** The words of a person's state, for the card, the sheet and screen readers. */
export function statusWords(user: UserSummary, now: number) {
  const line = statusLine(user, now);
  return {
    pill: line.pill,
    status: t(`users.status.${line.pill}`),
    detail: line.detail ? t(`users.${line.detail.key}`, { n: line.detail.n }) : null,
  };
}

/** A dot and the word, never colour alone, then how long the invite still works. */
export function UserStatus({ user, now }: { user: UserSummary; now: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { pill, status, detail } = statusWords(user, now);
  return (
    <View style={styles.row}>
      <View style={styles.pill}>
        <View style={[styles.dot, { backgroundColor: dots(colors)[pill] }]} />
        <Text>{status}</Text>
      </View>
      {detail ? (
        <Text tone="muted" style={styles.detail}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
    pill: {
      minHeight: 26,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      paddingHorizontal: space[3],
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.raised,
    },
    dot: { width: 10, height: 10, borderRadius: 5 },
    // It wraps inside the card instead of running out of it.
    detail: { flexShrink: 1 },
  }),
);
