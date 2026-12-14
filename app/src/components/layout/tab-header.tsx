import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { colors, MIN_TARGET, space } from '../../theme/theme.ts';
import { YanMonogram } from '../brand/yan-logo.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// The top of every tab: monogram at the start, the account button at the end (More is a pushed screen, M1 spec D3),
// then the screen title. Never the lockup here: one logo per screen.
export function TabHeader({ title }: { title: string }) {
  const router = useRouter();
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <YanMonogram size={28} label={t('common.appName')} />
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
      <Text variant="title">{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[3], paddingTop: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
});
