import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientLeadRow, StaffLeadRow, WaitingLeadRow } from '../../contracts/leads.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';
import { OwnerChip } from './owner-chip.tsx';
import { SourceTag, sourceLabel } from './source-tag.tsx';
import { StatusLabel } from './status-label.tsx';

// The Overview's waiting list has no owner (WaitingLeadRow); every other list does, for a client user too (R16).
type Row = WaitingLeadRow | ClientLeadRow | StaffLeadRow;

/** One line of context under the status: the first form answer, then the campaign. */
export function leadContext(row: Row): string | null {
  const first = Object.values(row.answers).find((v) => v.trim() !== '');
  return first ?? row.campaign ?? null;
}

// A lead as a card (M10 S4): the name with the age at the end, the source mark and name, the campaign or the first form
// answer (up to two lines), "Waiting for you" while a client has not marked it, then the status pill at the start
// (never shrunk) and the owner at the end (a client user sees the owner too since R16). A client also sees "Waiting for you" on a lead it has not marked yet:
// that follows the role and the status (`forClient`), not a missing owner. The whole card opens the lead. Long names
// truncate, never overflow.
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
  const { name: sourceText, sub } = sourceLabel(row.source, row.answers);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        sub ? `${sourceText}. ${sub}` : sourceText,
        t(`leads.status.${row.status}`),
        'ownerName' in row ? (row.ownerName ?? t('leads.unassigned')) : null,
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
      <SourceTag source={row.source} answers={row.answers} compact />
      {context ? (
        <Text tone="muted" numberOfLines={2}>
          {context}
        </Text>
      ) : null}
      {waiting ? (
        <View style={styles.meta}>
          <View style={styles.accentDot} />
          <Text variant="label" tone="accent" style={styles.waiting}>
            {t('leads.waiting')}
          </Text>
        </View>
      ) : null}
      <View style={styles.footer}>
        <View style={styles.status}>
          <StatusLabel status={row.status} />
        </View>
        {'ownerName' in row ? <OwnerChip ownerId={row.ownerId} ownerName={row.ownerName} /> : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.panel,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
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
  // The status pill never shrinks: it is read in full, whatever sits beside it.
  status: { flexShrink: 0 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  waiting: { flexShrink: 1 },
  footer: {
    marginTop: space[1],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  accentDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
});
