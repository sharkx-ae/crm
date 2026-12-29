import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceMark } from '../leads/source-mark.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// The WhatsApp number button beside the Inbox search (M10 S2): the chat mark, the current choice, a down arrow. It
// opens the numbers sheet. The label is the choice in words: "All numbers", a number's name, or "Choose a number" when
// the chosen one was deleted.
export function NumberButton({ name }: { name: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const large = useLargeText();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('inbox.numbers.button', { name })}
      onPress={() => router.push('/inbox-numbers')}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <SourceMark source="whatsapp" size={20} />
      <View style={[styles.label, !large && styles.capped]}>
        <Text numberOfLines={large ? undefined : 1}>{name}</Text>
      </View>
      <Icon name="down" size={18} color={colors.inkMuted} />
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    button: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      paddingHorizontal: space[3],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
    },
    pressed: { backgroundColor: colors.hover },
    // Under the search box, with large text, the name takes the width it needs.
    label: { flexShrink: 1 },
    capped: { maxWidth: 160 },
  }),
);
