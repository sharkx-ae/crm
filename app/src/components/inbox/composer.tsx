import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { InboxChat } from '../../contracts/inbox.ts';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { t } from '../../lib/i18n/index.ts';
import {
  type ComposerBlock,
  NEAR_LIMIT,
  newRequestId,
  sendable,
  sendProblem,
  WA_MAX_TEXT,
} from '../../lib/inbox/composer.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { colors, fonts, MAX_FONT_SCALE, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { contentColumn } from '../layout/column.ts';
import { Button } from '../ui/button.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// R8, M0 decision 7b: the reply bar under a thread. Text only, inside the 24 h window, on a connected number; one
// Spectrum primary (Send). When it is off, one sentence says why and nothing can be typed. The api checks the same
// rules. One request id per message being written, so a double tap or a retry after a dropped connection is one
// message; it changes only when the message was accepted.
export function Composer({
  projectId,
  chat,
  name,
  block,
  onSent,
}: {
  projectId: string;
  chat: InboxChat;
  name: string;
  block: ComposerBlock;
  onSent: () => void;
}) {
  const { api } = useSession();
  const insets = useSafeAreaInsets();
  const keyboard = keyboardPadding(useKeyboardHeight(), insets.bottom);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(newRequestId());

  if (block) {
    return (
      <View style={[styles.bar, { paddingBottom: keyboard }]}>
        <View style={[styles.note, contentColumn]}>
          <Icon name="lock" size={20} color={colors.inkMuted} />
          <Text tone="muted" style={styles.flex}>
            {block === 'window'
              ? t('inbox.composer.windowClosed')
              : t('inbox.composer.numberNotConnected')}
          </Text>
        </View>
      </View>
    );
  }

  const send = async () => {
    if (busy || !sendable(text)) return;
    setBusy(true);
    setError(null);
    try {
      await api.sendMessage(projectId, chat.conversationId, text, requestId.current);
      setText('');
      requestId.current = newRequestId();
      onSent();
    } catch (e) {
      // The text and the request id stay, so Send tries the same message again.
      setError(t(`inbox.composer.error.${sendProblem(e)}`));
    } finally {
      setBusy(false);
    }
  };

  const over = text.length > WA_MAX_TEXT;
  return (
    <View style={[styles.bar, { paddingBottom: keyboard }]}>
      <View style={[styles.col, contentColumn]}>
        {error ? (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.row}>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            placeholder={t('inbox.composer.placeholder')}
            placeholderTextColor={colors.inkFaint}
            selectionColor={colors.accent}
            accessibilityLabel={t('inbox.composer.label', { name })}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            editable={!busy}
            style={styles.input}
          />
          <Button
            label={busy ? t('inbox.composer.sending') : t('inbox.composer.send')}
            variant="primary"
            fullWidth={false}
            loading={busy}
            disabled={!sendable(text)}
            onPress={send}
          />
        </View>
        {text.length >= NEAR_LIMIT ? (
          <Text variant="label" tone="muted" accessibilityLiveRegion="polite">
            {over
              ? t('inbox.composer.tooLong', { n: text.length, max: WA_MAX_TEXT })
              : t('inbox.composer.counter', { n: text.length, max: WA_MAX_TEXT })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.panel },
  note: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4] },
  col: { gap: space[2], padding: space[3] },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  input: {
    flex: 1,
    minHeight: MIN_TARGET,
    maxHeight: 132,
    paddingHorizontal: space[3],
    paddingTop: space[3],
    paddingBottom: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.page,
    color: colors.ink,
    fontFamily: fonts.text,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: 'top',
  },
  error: { color: colors.ink },
});
