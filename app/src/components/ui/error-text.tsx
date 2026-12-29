import { StyleSheet, View } from 'react-native';
import { space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Icon } from './icon.tsx';
import { Text } from './text.tsx';

/** What is wrong, under the thing it is about: the alert icon in Ember and the words in ink, never Ember text. */
export function ErrorText({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Icon name="alert" size={16} color={colors.danger} />
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  text: { flex: 1 },
});
