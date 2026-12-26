import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientLeadRow, StaffLeadRow, WaitingLeadRow } from '../../contracts/leads.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';
import { SourceTag } from './source-tag.tsx';
import { StatusLabel } from './status-label.tsx';

// The Overview's waiting list has no owner (WaitingLeadRow); every other list does, for a client user too (R16).
type Row = WaitingLeadRow | ClientLeadRow | StaffLeadRow;

/** One line of context under the status: the first form answer, then the campaign. */
export function leadContext(row: Row): string | null {
  const first = Object.values(row.answers).find((v) => v.trim() !== '');
  return first ?? row.campaign ?? null;
}

const owner = (row: Row) => ('ownerName' in row ? (row.ownerName ?? t('leads.unassigned')) : null);

// A lead as a card, not a table row (M0d): name, source, status, time since, and the owner when the row has one (a
// client user sees it since R16). A client also sees "Waiting for you" on a lead it has not marked yet: that follows
// the role and the status (`forClient`), not a missing owner. Long names truncate, never overflow.
export const LeadCard = memo(function LeadCard({
  row,
  onPress,
  forClient = false,
}: {
  row: Row;
  onPress: (row: Row) => void;
  /** The person looking is a client user. */
  forClient?: boolean;
}) {
  const name = row.name ?? t('leads.detail.unnamed');
  const when = timeAgo(row.createdAt);
  const waiting = forClient && row.status === 'new';
  const context = leadContext(row);
  const who = owner(row);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        row.source,
        t(`leads.status.${row.status}`),
        when,
        waiting ? t('leads.waiting') : null,
      ]
        .filter(Boolean)
        .join('. ')}
      onPress={() => onPress(row)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <Text variant="bodyStrong" numberOfLines={1} style={styles.name}>
          {name}
        </Text>
        <Text tone="muted" numberOfLines={1} style={styles.when}>
          {when}
        </Text>
      </View>
      <View style={styles.meta}>
        <SourceTag source={row.source} />
        <StatusLabel status={row.status} />
      </View>
      {context ? (
        <Text tone="muted" numberOfLines={1}>
          {context}
        </Text>
      ) : null}
      {waiting ? (
        <View style={styles.meta}>
          <View style={styles.accentDot} />
          <Text variant="label" tone="accent">
            {t('leads.waiting')}
          </Text>
        </View>
      ) : null}
      {who ? (
        <Text variant="label" tone="muted" numberOfLines={1}>
          {who}
        </Text>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.panel,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[4],
    gap: space[2],
    minHeight: 64,
  },
  pressed: { backgroundColor: colors.hover },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  name: { flex: 1 },
  when: { flexShrink: 0 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  accentDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
});
