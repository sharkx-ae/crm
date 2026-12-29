import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { fonts, MAX_FONT_SCALE, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';

export function SearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  // With large text a longer hint would be cut off inside the box: it says Search, and screen readers hear it all.
  const large = useLargeText();
  return (
    <View style={styles.box}>
      <Icon name="search" size={22} color={colors.inkMuted} />
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={large ? t('common.search') : placeholder}
        placeholderTextColor={colors.inkMuted}
        selectionColor={colors.accent}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={styles.input}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          hitSlop={8}
          onPress={() => onChangeText('')}
        >
          <Icon name="close" size={20} color={colors.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      flex: 1,
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.field,
      paddingHorizontal: space[3],
    },
    input: {
      flex: 1,
      color: colors.ink,
      fontFamily: fonts.text,
      fontSize: 16,
      paddingVertical: space[2],
    },
  }),
);
