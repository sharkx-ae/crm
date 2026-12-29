import { StyleSheet, View } from 'react-native';
import type { TicketStatus } from '../../contracts/tickets.ts';
import { t } from '../../lib/i18n/index.ts';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// The status of a ticket, always a mark AND the word, never colour alone (brand, M10 S4 shape, 26 high and growing with
// the text size): Open = Mist outline, In progress = Blue dot, Resolved = a check.
export function TicketStatusPill({ status }: { status: TicketStatus }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View
      style={[
        styles.pill,
        status === 'open' && { borderWidth: 1, borderColor: colors.neutral },
        // In Light `raised` is the page colour, so the filled ones have the same hairline edge as a New lead's pill.
        status !== 'open' && {
          backgroundColor: colors.raised,
          borderWidth: 1,
          borderColor: colors.pillEdge,
        },
      ]}
    >
      {status === 'resolved' ? (
        <Icon name="check" size={16} color={colors.accent} />
      ) : (
        <View
          style={[
            styles.dot,
            status === 'in_progress' ? { backgroundColor: colors.yan.blue } : styles.ring,
          ]}
        />
      )}
      <Text numberOfLines={1}>{t(`support.status.${status}`)}</Text>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    pill: {
      minHeight: 26,
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: space[2],
      paddingHorizontal: space[3],
      paddingVertical: 2,
      borderRadius: 13,
    },
    dot: { width: 10, height: 10, borderRadius: 5 },
    ring: { borderWidth: 1.5, borderColor: colors.neutral },
  }),
);
