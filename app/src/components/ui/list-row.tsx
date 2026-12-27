import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme/theme.ts';
import { Icon, type IconName } from './icon.tsx';
import { Text } from './text.tsx';

/** A panel of rows with a hairline between them. */
export function ListCard({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

/** One row that opens something: icon, name, chevron. 56 high, more when the text is large. */
export function ListRow({
  icon,
  title,
  onPress,
  first = false,
  link = false,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  /** The first row of a card has no line above it. */
  first?: boolean;
  /** Opens outside the app (a web page). */
  link?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !first && styles.line, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} color={colors.link} />
      <Text numberOfLines={2} style={styles.title}>
        {title}
      </Text>
      <Icon name="forward" size={20} color={colors.inkMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.panel,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[2],
  },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { backgroundColor: colors.raised },
  title: { flex: 1 },
});
