import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { layout, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Hairline } from './hairline.tsx';
import { Icon, type IconName } from './icon.tsx';
import { Text } from './text.tsx';

/** A panel of rows with a hairline between them. */
export function ListCard({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
}

/** One row that opens something: icon, name, chevron. 56 high, more when the text is large. */
export function ListRow({
  icon,
  title,
  onPress,
  first = false,
  link = false,
  action = false,
  danger = false,
  hint,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  /** The first row of a card has no line above it. */
  first?: boolean;
  /** Opens outside the app (a web page). */
  link?: boolean;
  /** Does something in a sheet instead of opening a screen: no chevron. */
  action?: boolean;
  /** Deletes or removes: a danger icon, the words stay in ink (brand). */
  danger?: boolean;
  /** A second line in muted ink. */
  hint?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={hint ? `${title}. ${hint}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {first ? null : <Hairline start={TEXT_START} />}
      <Icon
        name={icon}
        size={ICON}
        color={danger ? colors.danger : action ? colors.ink : colors.link}
      />
      <View style={styles.title}>
        <Text variant={hint ? 'bodyStrong' : 'body'}>{title}</Text>
        {hint ? <Text tone="muted">{hint}</Text> : null}
      </View>
      {action ? null : <Icon name="forward" size={20} color={colors.inkMuted} />}
    </Pressable>
  );
}

const ICON = 22;
// Where a row's words begin: the hairline begins there too.
const TEXT_START = layout.card + ICON + layout.icon;

const useStyles = themed((colors) =>
  StyleSheet.create({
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
      gap: layout.icon,
      paddingHorizontal: layout.card,
      paddingVertical: space[2],
    },
    pressed: { backgroundColor: colors.raised },
    title: { flex: 1, gap: layout.line },
  }),
);
