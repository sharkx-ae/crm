import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { t } from '../../lib/i18n/index.ts';
import { bubbleKind } from '../../lib/inbox/bubble.ts';
import { canRetry } from '../../lib/inbox/composer.ts';
import { clockIn } from '../../lib/inbox/thread-days.ts';
import { space } from '../../theme/theme.ts';
import { ThemeScope, themed } from '../../theme/theme-context.tsx';
import { Button } from '../ui/button.tsx';
import { Text } from '../ui/text.tsx';
import { MessageFile } from './message-file.tsx';
import { MessagePhoto } from './message-photo.tsx';
import { MessageStatus } from './message-status.tsx';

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
  timeZone,
  onRetry,
}: {
  message: WaChatMessage;
  projectId: string;
  /** The client project's zone: times follow it, as on the web, not the phone's own zone (M10 S3). */
  timeZone: string;
  onRetry?: (messageId: string) => void;
}) {
  const styles = useStyles();
  const mine = message.direction === 'out';
  const kind = bubbleKind(message);
  const note = sendNote(message);
  const retryable = message.status === 'failed' && canRetry(message.failure) && onRetry;
  const label = <Text tone={kind === 'text' ? 'ink' : 'muted'}>{messageText(message)}</Text>;
  const time = clockIn(message.ts, timeZone);
  const spoken = `${mine ? t('inbox.thread.business') : t('inbox.thread.customer')}. ${messageText(message)}. ${time}${note ? `. ${note}` : ''}`;
  // Where our message came from, in words: the CRM, or the WhatsApp Business app on the business's phone.
  const from =
    message.origin === 'crm'
      ? t('inbox.thread.sentFromCrm')
      : mine
        ? t('inbox.thread.sentFromApp')
        : null;
  const bubble = (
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
      <View
        style={styles.time}
        importantForAccessibility={kind === 'photo' ? 'no' : 'auto'}
        accessibilityElementsHidden={kind === 'photo'}
      >
        <Text variant="label" tone="muted" style={styles.timeText}>
          {[time, from].filter(Boolean).join(' · ')}
        </Text>
        {message.origin === 'crm' && message.status ? (
          <MessageStatus status={message.status} />
        ) : null}
      </View>
      {message.status === 'failed' ? (
        <Text
          variant="label"
          tone="ink"
          importantForAccessibility={kind === 'photo' ? 'no' : 'auto'}
          accessibilityElementsHidden={kind === 'photo'}
        >
          {t(`inbox.thread.failure.${message.failure ?? 'unknown'}`)}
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
  // Our side is Indigo in both themes, so everything inside it (ticks, files, Retry) takes the dark theme's colours,
  // as on the web (M24 S1).
  return mine ? <ThemeScope name="dark">{bubble}</ThemeScope> : bubble;
});

// M10 S3: corner radius 18, with a 6 pt corner at the bottom on the sender's side.
const BUBBLE_RADIUS = 18;
const TAIL_RADIUS = 6;

const useStyles = themed((colors) =>
  StyleSheet.create({
    bubble: {
      maxWidth: '82%',
      borderRadius: BUBBLE_RADIUS,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
      gap: space[1],
    },
    in: {
      alignSelf: 'flex-start',
      borderBottomStartRadius: TAIL_RADIUS,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.line,
    },
    out: {
      alignSelf: 'flex-end',
      backgroundColor: colors.yan.indigo,
      borderBottomEndRadius: TAIL_RADIUS,
    },
    time: {
      alignSelf: 'flex-end',
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[1],
      flexShrink: 1,
      maxWidth: '100%',
    },
    timeText: { letterSpacing: 0, flexShrink: 1 },
  }),
);
