import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Card } from '../ui/card.tsx';
import { Text } from '../ui/text.tsx';

export type ChartTable = { heads: string[]; rows: string[][] };

/** Rows of a chart's table shown before "Show all": a 90 day chart has 90 rows. */
const FIRST_ROWS = 12;

/**
 * One chart in a card (M18 S1): a title, a caption, the chart, and "Show as table" under it. The table holds the same
 * numbers as the picture, so nothing is readable by colour or shape alone. The chart itself reads one sentence to a
 * screen reader (its own accessibility label), and the visible sentence under the title is hidden from them so it is not
 * said twice.
 */
export function ChartCard({
  title,
  caption,
  children,
  table,
}: {
  title: string;
  /** The visible sentence under the title. */
  caption?: string;
  children: ReactNode;
  table?: ChartTable;
}) {
  const styles = useStyles();
  const [asTable, setAsTable] = useState(false);
  const [all, setAll] = useState(false);
  const shown = table ? (all ? table.rows : table.rows.slice(0, FIRST_ROWS)) : [];
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyStrong" accessibilityRole="header">
          {title}
        </Text>
        {caption ? (
          <Text variant="label" tone="muted" style={styles.caption} importantForAccessibility="no">
            {caption}
          </Text>
        ) : null}
      </View>
      {asTable && table ? (
        <View accessibilityLabel={title}>
          <View style={styles.tableRow}>
            {table.heads.map((h, i) => (
              <View key={h} style={i === 0 ? styles.first : styles.num}>
                <Text variant="label" tone="muted" numberOfLines={2}>
                  {h}
                </Text>
              </View>
            ))}
          </View>
          {shown.map((row, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a 366 day table repeats the same "day month" label
            <View key={`${r}-${row[0]}`} style={[styles.tableRow, styles.line]} accessible>
              {row.map((cell, i) => (
                <View
                  key={`${row[0]}-${table.heads[i]}`}
                  style={i === 0 ? styles.first : styles.num}
                >
                  <Text>{cell}</Text>
                </View>
              ))}
            </View>
          ))}
          {!all && table.rows.length > FIRST_ROWS ? (
            <Toggle
              label={t('reports.table.showAll', { n: table.rows.length })}
              onPress={() => setAll(true)}
            />
          ) : null}
        </View>
      ) : (
        children
      )}
      {table ? (
        <Toggle
          label={asTable ? t('reports.table.hide') : t('reports.table.show')}
          onPress={() => setAsTable((v) => !v)}
        />
      ) : null}
    </Card>
  );
}

function Toggle({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.toggle}
    >
      <Text tone="link">{label}</Text>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: { gap: space[3] },
    head: { gap: space[1] },
    // sentence text, not mono caps: it is a sentence
    caption: { textTransform: 'none', letterSpacing: 0 },
    toggle: { minHeight: MIN_TARGET, justifyContent: 'center', alignSelf: 'flex-start' },
    tableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      paddingVertical: space[2],
    },
    line: { borderTopWidth: 1, borderTopColor: colors.line },
    first: { flex: 2 },
    num: { flex: 1, alignItems: 'flex-end' },
  }),
);
