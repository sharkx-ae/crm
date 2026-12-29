import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { InboxChat } from '../../contracts/inbox.ts';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { previewText } from '../../lib/inbox/preview.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { layout, MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { CardHead } from '../ui/card-head.tsx';
import { Hairline } from '../ui/hairline.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

export const chatName = (c: InboxChat) => c.contactName?.trim() || c.contactPhoneDisplay;
/** The line under the name: the last message, with "You: " in front when it was ours. */
export const chatPreview = (c: InboxChat) =>
  previewText(
    c,
    (type) => t(`inbox.type.${type}`),
    (preview) => t('inbox.list.you', { preview }),
  );

// A conversation as a row: initials, name or number, the last message, the time, and an unread dot with its count.
export const ChatRow = memo(function ChatRow({
  chat,
  onPress,
  numberName,
}: {
  chat: InboxChat;
  onPress: (c: InboxChat) => void;
  /** The WhatsApp number this chat is on, shown as a third line while "All numbers" is chosen (M10 S2). */
  numberName?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const large = useLargeText();
  const unread = chat.unreadCount > 0;
  const when = chat.lastMessageAt ? timeAgo(chat.lastMessageAt) : '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        chatName(chat),
        chatPreview(chat),
        when,
        numberName ? t('inbox.numbers.rowOn', { name: numberName }) : null,
        unread ? t('inbox.unreadBadge', { n: chat.unreadCount }) : null,
        chat.starred ? t('inbox.starred') : null,
      ]
        .filter(Boolean)
        .join('. ')}
      onPress={() => onPress(chat)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Hairline start={MIN_TARGET + layout.picture} bottom />
      <View
        style={[styles.avatar, { backgroundColor: personColor(chat.contactId, colors).fill }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Text variant="bodyStrong" style={{ color: personColor(chat.contactId, colors).ink }}>
          {initials(chatName(chat))}
        </Text>
      </View>
      <View style={styles.main}>
        <CardHead
          title={chatName(chat)}
          variant={unread ? 'bodyStrong' : 'body'}
          end={
            <View style={styles.meta}>
              {chat.starred ? <Icon name="star" size={16} color={colors.accent} filled /> : null}
              <Text tone="muted">{when}</Text>
            </View>
          }
        />
        <View style={styles.top}>
          <Text
            tone={unread ? 'ink' : 'muted'}
            variant={unread ? 'bodyStrong' : 'body'}
            numberOfLines={large ? 2 : 1}
            style={styles.name}
          >
            {chatPreview(chat)}
          </Text>
          {unread ? (
            <View style={styles.badge}>
              <Text variant="label" style={styles.badgeText}>
                {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
              </Text>
            </View>
          ) : null}
        </View>
        {numberName ? (
          <Text variant="label" numberOfLines={large ? undefined : 1}>
            {numberName}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: layout.picture,
      paddingVertical: space[3],
    },
    pressed: { backgroundColor: colors.hover },
    avatar: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: MIN_TARGET / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    main: { flex: 1, gap: layout.line },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: layout.picture,
    },
    name: { flex: 1 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: layout.line },
    badge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: space[1],
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { color: colors.onFill, lineHeight: 16 },
  }),
);
