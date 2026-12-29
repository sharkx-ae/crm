import { StyleSheet, View } from 'react-native';
import type { UserSummary } from '../../contracts/auth.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout, MIN_TARGET } from '../../theme/theme.ts';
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
  const large = useLargeText();
  return (
    <Card>
      <View style={styles.head}>
        <View
          accessible
          accessibilityLabel={[user.name, user.email, status, detail].filter(Boolean).join('. ')}
          style={[styles.who, large && styles.whoStacked]}
        >
          <Initials name={user.name} seed={user.id} size={44} />
          <View style={large ? styles.lines : styles.flex}>
            <Text variant="bodyStrong">{user.name}</Text>
            <Text tone="muted">{user.email}</Text>
          </View>
        </View>
        <IconButton
          icon="dots"
          framed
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
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: layout.icon },
  who: { flex: 1, flexDirection: 'row', gap: layout.picture, minHeight: MIN_TARGET },
  flex: { flex: 1, gap: layout.line },
  // With large text the name and the address go under the circle, so a long word is not broken.
  whoStacked: { flexDirection: 'column' },
  lines: { gap: layout.line },
});
