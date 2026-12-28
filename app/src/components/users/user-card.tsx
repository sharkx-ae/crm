import { StyleSheet, View } from 'react-native';
import type { UserSummary } from '../../contracts/auth.ts';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { Card } from '../ui/card.tsx';
import { IconButton } from '../ui/icon-button.tsx';
import { Initials } from '../ui/initials.tsx';
import { Text } from '../ui/text.tsx';
import { statusWords, UserStatus } from './user-status.tsx';

// One person (M17 S1, M19 S2): the text is read as one, the menu button beside it on its own.
export function UserCard({
  user,
  now,
  onActions,
}: {
  user: UserSummary;
  now: number;
  onActions: (user: UserSummary) => void;
}) {
  const { status, detail } = statusWords(user, now);
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View
          accessible
          accessibilityLabel={[user.name, user.email, status, detail].filter(Boolean).join('. ')}
          style={styles.who}
        >
          <Initials name={user.name} seed={user.id} size={44} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {user.name}
            </Text>
            <Text tone="muted">{user.email}</Text>
          </View>
        </View>
        <IconButton
          icon="dots"
          label={t('users.actionsFor', { name: user.name })}
          onPress={() => onActions(user)}
        />
      </View>
      {/* Already in the label above: not read a second time. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <UserStatus user={user} now={now} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3] },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  who: { flex: 1, flexDirection: 'row', gap: space[3], minHeight: MIN_TARGET },
  flex: { flex: 1 },
});
