import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { t } from '../../lib/i18n/index.ts';
import { bubbleKind } from '../../lib/inbox/bubble.ts';
import { canRetry } from '../../lib/inbox/composer.ts';
import { colors, radius, space } from '../../theme/theme.ts';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';
import { MessageFile } from './message-file.tsx';
import { MessagePhoto } from './message-photo.tsx';

const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

/** What a message says: its text, or the name of its kind for media (a photo is "Photo", never a blank bubble). */
export const messageText = (m: Pick<WaChatMessage, 'text' | 'type'>) =>
  m.text?.trim() ? m.text : t(`inbox.type.${m.type}`);

// What the message adds to its spoken label: a failed or waiting send from the CRM (R8) must never read as delivered.
const sendNote = (m: WaChatMessage) => {
  if (m.origin !== 'crm') return null;
  if (m.status === 'failed') {
    return `${t('inbox.thread.status.failed')}. ${t(`inbox.thread.failure.${m.failure ?? 'unknown'}`)}`;
  }
  return m.status ? t(`inbox.thread.status.${m.status}`) : null;
};

// The customer's messages sit at the start, the business's at the end. Direction is also in the spoken label, so it
// is never carried by position or colour alone. R7 and R15: a photo shows as a picture, a video, voice note or
// document as a file row; what the app cannot show keeps its typed label.
export const MessageBubble = memo(function MessageBubble({
  message,
  projectId,
  onRetry,
}: {
  message: WaChatMessage;
  projectId: string;
  onRetry?: (messageId: string) => void;
}) {
  const mine = message.direction === 'out';
  const kind = bubbleKind(message);
  const note = sendNote(message);
  const retryable = message.status === 'failed' && canRetry(message.failure) && onRetry;
  const label = <Text tone={kind === 'text' ? 'ink' : 'muted'}>{messageText(message)}</Text>;
  const spoken = `${mine ? t('inbox.thread.business') : t('inbox.thread.customer')}. ${messageText(message)}. ${clock(message.ts)}${note ? `. ${note}` : ''}`;
  return (
    <View
      // A bubble with a Retry button is not one spoken group: the button must stay reachable.
      accessible={kind !== 'photo' && !retryable}
      accessibilityLabel={kind === 'photo' || retryable ? undefined : spoken}
      style={[styles.bubble, mine ? styles.out : styles.in]}
    >
      {kind === 'photo' ? (
        <MessagePhoto message={message} projectId={projectId} spoken={spoken} fallback={label} />
      ) : kind === 'file' || kind === 'tooLarge' ? (
        <MessageFile message={message} tooLarge={kind === 'tooLarge'} />
      ) : (
        label
      )}
      <Text
        variant="label"
        tone="muted"
        style={styles.time}
        importantForAccessibility={kind === 'photo' ? 'no' : 'auto'}
        accessibilityElementsHidden={kind === 'photo'}
      >
        {[clock(message.ts), message.origin === 'crm' ? t('inbox.thread.sentFromCrm') : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {note ? (
        <Text
          variant="label"
          tone="muted"
          importantForAccessibility={kind === 'photo' ? 'no' : 'auto'}
          accessibilityElementsHidden={kind === 'photo'}
        >
          {note}
        </Text>
      ) : null}
      {retryable ? (
        <Button
          label={t('inbox.thread.retry')}
          fullWidth={false}
          onPress={() => onRetry(message.id)}
        />
      ) : null}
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
