import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Text } from '../ui/text.tsx';

const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

/** What a message says: its text, or the name of its kind for media (a photo is "Photo", never a blank bubble). */
export const messageText = (m: Pick<WaChatMessage, 'text' | 'type'>) =>
  m.text?.trim() ? m.text : t(`inbox.type.${m.type}`);

// The customer's messages sit at the start, the business's at the end. Direction is also in the spoken label, so it
// is never carried by position or colour alone.
export const MessageBubble = memo(function MessageBubble({ message }: { message: WaChatMessage }) {
  const mine = message.direction === 'out';
  const media = !message.text?.trim();
  return (
    <View
      accessible
      accessibilityLabel={`${mine ? t('inbox.thread.business') : t('inbox.thread.customer')}. ${messageText(message)}. ${clock(message.ts)}`}
      style={[styles.bubble, mine ? styles.out : styles.in]}
    >
      <Text tone={media ? 'muted' : 'ink'}>{messageText(message)}</Text>
      <Text variant="label" tone="muted" style={styles.time}>
        {clock(message.ts)}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.panel,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    gap: space[1],
  },
  in: {
    alignSelf: 'flex-start',
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line,
  },
  out: { alignSelf: 'flex-end', backgroundColor: colors.raised },
  time: { alignSelf: 'flex-end', letterSpacing: 0 },
});
