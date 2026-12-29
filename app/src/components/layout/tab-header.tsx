import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { YanMonogram } from '../brand/yan-logo.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// The top of every tab: monogram at the start, the account button at the end (More is a pushed screen, M1 spec D3),
// with the screen title between them on the same row (one line, not two). Never the lockup here: one logo per screen.
export function TabHeader({ title }: { title: string }) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <YanMonogram size={28} label={t('common.appName')} />
        <Text
          variant="title"
          numberOfLines={2}
          // A one-word title cannot wrap: it grows less than the body, so it is never cut off (M24 S2).
          maxFontSizeMultiplier={1.4}
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('shell.header.account')}
          hitSlop={4}
          onPress={() => router.push('/more')}
          style={styles.avatar}
        >
          <Icon name="user" size={22} />
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    wrap: { paddingTop: space[1] },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    title: { flex: 1 },
    avatar: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: MIN_TARGET / 2,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
    },
  }),
);
