import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ConversionEventRow } from '../../contracts/conversion.ts';
import { leadTitle, reasonText, stateIcon } from '../../lib/conversion/log.ts';
import { dueLabel } from '../../lib/format/due.ts';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceMark } from '../leads/source-mark.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

const MARK = { meta: 'meta', google: 'googleAds' } as const;

// A mark AND the word, never colour alone (brand).
function StatePill({ state }: { state: ConversionEventRow['state'] }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const icon = stateIcon(state);
  return (
    <View style={styles.pill}>
      {icon ? (
        <Icon name={icon} size={16} color={icon === 'alert' ? colors.danger : colors.accent} />
      ) : (
        <View style={[styles.dot, state === 'skipped' ? styles.off : styles.waiting]} />
      )}
      <Text numberOfLines={1}>{t(`conversion.state.${state}`)}</Text>
    </View>
  );
}

/** One event of the log: the lead, its status, the platform, how it went and why. A tap opens the lead. */
export const EventCard = memo(function EventCard({
  row,
  timeZone,
  onOpen,
}: {
  row: ConversionEventRow;
  timeZone: string;
  onOpen: (leadId: string) => void;
}) {
  const styles = useStyles();
  const name = leadTitle(row);
  const reason = reasonText(row.error);
  const attempts = t('conversion.attempts', { count: row.attempts });
  const when = dueLabel(row.createdAt, timeZone);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        t(`conversion.status.${row.status}`),
        t(`conversion.platform.${row.platform}`),
        t(`conversion.state.${row.state}`),
        attempts,
        when,
        reason,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={t('conversion.openLead')}
      onPress={() => onOpen(row.leadId)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.head}>
        <Text variant="bodyStrong" numberOfLines={2} style={styles.name}>
          {name}
        </Text>
        <StatusLabel status={row.status} />
      </View>
      <View style={styles.line}>
        <SourceMark source={MARK[row.platform]} />
        <Text>{t(`conversion.platform.${row.platform}`)}</Text>
        <StatePill state={row.state} />
      </View>
      {reason ? <Text>{reason}</Text> : null}
      <Text tone="muted">{`${attempts} · ${when}`}</Text>
    </Pressable>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      minHeight: MIN_TARGET,
      gap: space[2],
      padding: space[4],
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
    },
    pressed: { backgroundColor: colors.hover },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: space[2],
    },
    name: { flexShrink: 1 },
    line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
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
    waiting: { backgroundColor: colors.yan.blue },
    off: { borderWidth: 1.5, borderColor: colors.neutral },
  }),
);
