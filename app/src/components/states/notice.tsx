import { StyleSheet, View } from 'react-native';
import { colors, space } from '../../theme/theme.ts';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** A line of information above a form or a list (session ended, offline). Icon and words, never colour alone. */
export function Notice({ icon = 'info', text }: { icon?: IconName; text: string }) {
  return (
    <View accessibilityRole="alert" accessible style={styles.bar}>
      <Icon name={icon} size={20} />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    borderRadius: 14,
    backgroundColor: colors.raised,
  },
  text: { flex: 1 },
});
