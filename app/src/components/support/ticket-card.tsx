import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import type { TicketRow } from '../../contracts/tickets.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { cardShell, MIN_TARGET } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { CardHead } from '../ui/card-head.tsx';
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
      <CardHead title={row.subject} lines={3} end={<TicketStatusPill status={row.status} />} />
      {showProject ? <Text tone="muted">{row.projectName}</Text> : null}
      <Text variant="label">{t('support.raisedBy', { name: who, time: when })}</Text>
    </Pressable>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: { ...cardShell(colors), minHeight: MIN_TARGET },
    pressed: { backgroundColor: colors.hover },
  }),
);
