import { StyleSheet, View } from 'react-native';
import { space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

/** A centred pill between two days of a chat ("Today", "15 Jun"), like the web's day separator (M10 S3). */
export function DayPill({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.wrap} accessibilityRole="header">
      <View style={styles.pill}>
        <Text variant="label" tone="muted">
          {label}
        </Text>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', paddingVertical: space[2] },
    pill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      paddingHorizontal: space[3],
      paddingVertical: space[1],
    },
  }),
);
