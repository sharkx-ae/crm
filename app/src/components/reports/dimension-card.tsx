import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import type { DimRow } from '../../lib/reports/dimensions.ts';
import { periodChange } from '../../lib/reports/dimensions.ts';
import { changeShort, changeSpoken, count, minutes, rate } from '../../lib/reports/numbers.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { Card } from '../ui/card.tsx';
import { Text } from '../ui/text.tsx';

/**
 * One row of the breakdown as a card (M18 S1): the name and its leads, then MQL rate, SQL rate, median first reply and
 * the change from the period before. Four columns on a phone, two when the text is large so nothing is cut off. A row
 * that Leads can filter by is one button (the whole card).
 */
export function DimensionCard({
  row,
  days,
  onOpen,
}: {
  row: DimRow;
  days: number;
  onOpen?: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const change = periodChange(row.leads, row.previousLeads);
  const cells = [
    { key: 'mqlRate', label: t('reports.col.mqlRate'), value: rate(row.mqlRate) },
    { key: 'sqlRate', label: t('reports.col.sqlRate'), value: rate(row.sqlRate) },
    { key: 'reply', label: t('reports.col.medianReply'), value: minutes(row.medianReplyMin) },
    { key: 'change', label: t('reports.col.change'), value: changeShort(change) },
  ];
  const leads = t(row.leads === 1 ? 'reports.leadsOne' : 'reports.leadsOther', {
    n: count(row.leads),
  });
  const spoken = t('reports.a11y.row', {
    label: row.label,
    leads,
    mqlRate: cells[0]?.value ?? '',
    sqlRate: cells[1]?.value ?? '',
    reply: cells[2]?.value ?? '',
    change: changeSpoken(change, days),
  });
  const body = (
    <Card style={styles.card}>
      <View style={styles.top}>
        <Text variant="bodyStrong" numberOfLines={2} style={styles.name}>
          {row.label}
        </Text>
        <Text variant="bodyStrong">{count(row.leads)}</Text>
      </View>
      <View style={styles.grid}>
        {cells.map((c) => (
          <View key={c.key} style={fontScale > 1.2 ? styles.cellTwo : styles.cellFour}>
            <Text tone="muted" style={styles.small} numberOfLines={2}>
              {c.label}
            </Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {c.value}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
  return onOpen ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={t('reports.dim.open')}
      onPress={onOpen}
      style={styles.press}
    >
      {body}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={spoken}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  press: { minHeight: MIN_TARGET },
  card: { gap: space[3] },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space[3],
  },
  name: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space[3] },
  cellFour: { width: '25%', gap: 2, paddingEnd: space[1] },
  cellTwo: { width: '50%', gap: 2, paddingEnd: space[1] },
  small: { fontSize: 12, lineHeight: 16 },
});
