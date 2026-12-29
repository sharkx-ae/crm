import { type ComponentRef, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { count } from '../../lib/reports/numbers.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

export const leadCount = (n: number) =>
  t(n === 1 ? 'pipeline.leadOne' : 'pipeline.leadMany', { n: count(n) });

// The stages in pipeline order, each with its total (M14 S2). The chosen chip has a thicker edge as well as the highlight
// colours, at the same size (the padding gives up what the edge takes), and scrolls into view. At normal text size a long name is cut, its total never is; with large text the name
// wraps instead (M24 S2: nothing cut at 200 %).
export function StageChips({
  columns,
  selected,
  onSelect,
}: {
  columns: readonly BoardColumn[];
  selected: string | null;
  onSelect: (stageId: string) => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef(new Map<string, number>());
  const reveal = (id: string | null, animated: boolean) => {
    const x = id === null ? undefined : places.current.get(id);
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - space[8]), animated });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new choice moves the row, never a render
  useEffect(() => reveal(selected, true), [selected]);
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={t('pipeline.stages')}
      style={styles.scroller}
      contentContainerStyle={styles.row}
    >
      {columns.map(({ stage, total }) => {
        const on = stage.id === selected;
        return (
          <View
            key={stage.id}
            onLayout={(e) => {
              const known = places.current.has(stage.id);
              places.current.set(stage.id, e.nativeEvent.layout.x);
              if (on && !known) reveal(stage.id, false);
            }}
          >
            <Pressable
              accessibilityRole="tab"
              accessibilityLabel={`${stage.name}, ${leadCount(total)}`}
              accessibilityState={{ selected: on }}
              onPress={() => onSelect(stage.id)}
              style={[styles.chip, on && styles.on]}
            >
              <Text numberOfLines={large ? undefined : 1} style={styles.name}>
                {stage.name}
              </Text>
              <Text tone="muted" style={styles.total}>
                {count(total)}
              </Text>
            </Pressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    scroller: { flexGrow: 0 },
    row: { gap: space[2], paddingHorizontal: space[4] },
    chip: {
      minHeight: MIN_TARGET,
      maxWidth: 280,
      paddingHorizontal: space[4],
      paddingVertical: 1,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
    },
    on: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
      borderWidth: 2,
      paddingHorizontal: space[4] - 1,
      paddingVertical: 0,
    },
    name: { flexShrink: 1 },
    total: { flexShrink: 0 },
  }),
);
