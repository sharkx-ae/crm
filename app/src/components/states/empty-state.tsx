import { StyleSheet, View } from 'react-native';
import { space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Button } from '../ui/button.tsx';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// One sentence, one action (M0d). The action is optional: a screen that only waits for data has none.
export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
}: {
  icon: IconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <Icon name={icon} size={32} color={colors.inkMuted} />
      <Text variant="section" style={styles.center}>
        {title}
      </Text>
      <Text tone="muted" style={styles.center}>
        {body}
      </Text>
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[10],
    paddingHorizontal: space[4],
  },
  center: { textAlign: 'center' },
});
