import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { InboxChat } from '../../contracts/inbox.ts';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { previewText } from '../../lib/inbox/preview.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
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
      <View
        style={[styles.avatar, { backgroundColor: personColor(chat.contactId, colors).fill }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Text variant="bodyStrong" style={{ color: personColor(chat.contactId, colors).ink }}>
          {initials(chatName(chat))}
        </Text>
      </View>
      <View style={styles.main}>
        <View style={styles.top}>
          <Text variant={unread ? 'bodyStrong' : 'body'} numberOfLines={1} style={styles.name}>
            {chatName(chat)}
          </Text>
          <View style={styles.meta}>
            {chat.starred ? <Icon name="star" size={16} color={colors.accent} filled /> : null}
            <Text tone="muted" numberOfLines={1}>
              {when}
            </Text>
          </View>
        </View>
        <View style={styles.top}>
          <Text
            tone={unread ? 'ink' : 'muted'}
            variant={unread ? 'bodyStrong' : 'body'}
            numberOfLines={1}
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
          <Text variant="label" tone="muted" numberOfLines={1}>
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
      gap: space[3],
      paddingVertical: space[3],
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    pressed: { backgroundColor: colors.hover },
    avatar: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: MIN_TARGET / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    main: { flex: 1, gap: 2 },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space[3],
    },
    name: { flex: 1 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
    badge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      paddingHorizontal: space[1],
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: { color: colors.onFill, lineHeight: 16, letterSpacing: 0 },
  }),
);
