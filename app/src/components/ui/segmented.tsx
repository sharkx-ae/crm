import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from './text.tsx';

export type Segment<T extends string> = { id: T; label: string; count?: number };

/** "99+" above 99, as on the web. */
export const countLabel = (n: number): string => (n > 99 ? '99+' : String(n));

// One control on a single track (M10 S3): the chosen segment is filled with `raised`. Scrolls sideways at large text
// sizes instead of cutting a word. Each segment is a tab for a screen reader, with its count in the spoken label.
export function Segmented<T extends string>({
  segments,
  value,
  onChange,
}: {
  segments: readonly Segment<T>[];
  value: T;
  onChange: (id: T) => void;
}) {
  const styles = useStyles();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      contentContainerStyle={styles.content}
      style={styles.scroll}
    >
      <View style={styles.track}>
        {segments.map((s) => {
          const selected = s.id === value;
          const counted = s.count !== undefined && s.count > 0;
          return (
            <Pressable
              key={s.id}
              accessibilityRole="tab"
              accessibilityLabel={counted ? `${s.label}. ${s.count}` : s.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(s.id)}
              style={[styles.segment, selected && styles.on]}
            >
              <Text
                variant={selected ? 'bodyStrong' : 'body'}
                tone={selected ? 'ink' : 'muted'}
                numberOfLines={1}
              >
                {s.label}
              </Text>
              {counted ? (
                <Text variant="label" tone={selected ? 'ink' : 'muted'}>
                  {countLabel(s.count ?? 0)}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    scroll: { flexGrow: 0 },
    content: { flexGrow: 1 },
    track: {
      flex: 1,
      flexDirection: 'row',
      padding: space[1],
      gap: space[1],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
    },
    segment: {
      flexGrow: 1,
      flexShrink: 0,
      minHeight: MIN_TARGET - 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space[1],
      paddingHorizontal: space[3],
      borderRadius: radius.control - 4,
    },
    on: { backgroundColor: colors.raised },
  }),
);
