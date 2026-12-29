import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { TicketRow } from '../../contracts/tickets.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';
import { TicketStatusPill } from './ticket-status.tsx';

// A ticket in the list: the subject (two lines at most), its status, who raised it and when. Staff also see which client
// project it is for. The whole card opens the ticket. The reader is told "{subject}, {status}, {time}".
export const TicketCard = memo(function TicketCard({
  row,
  showProject,
  onPress,
}: {
  row: TicketRow;
  showProject: boolean;
  onPress: (row: TicketRow) => void;
}) {
  const styles = useStyles();
  const who = row.createdByName ?? t('support.formerUser');
  const when = timeAgo(row.createdAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('support.card', {
        subject: row.subject,
        status: t(`support.status.${row.status}`),
        time: when,
      })}
      onPress={() => onPress(row)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Text variant="bodyStrong" numberOfLines={2}>
        {row.subject}
      </Text>
      <View style={styles.meta}>
        <TicketStatusPill status={row.status} />
      </View>
      {showProject ? (
        <Text tone="muted" numberOfLines={1}>
          {row.projectName}
        </Text>
      ) : null}
      <Text variant="label" tone="muted" numberOfLines={1}>
        {t('support.raisedBy', { name: who, time: when })}
      </Text>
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
    meta: { flexDirection: 'row' },
  }),
);
