import { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { InboxChat } from '../../contracts/inbox.ts';
import { keyboardPadding } from '../../lib/a11y/keyboard-padding.ts';
import { useKeyboardHeight } from '../../lib/a11y/use-keyboard-height.ts';
import { removePicked } from '../../lib/files/leftovers.ts';
import { t } from '../../lib/i18n/index.ts';
import {
  type Attachment,
  attachSendProblem,
  formatSize,
  WA_MAX_CAPTION,
} from '../../lib/inbox/attachment.ts';
import { takePicked } from '../../lib/inbox/choose-file.ts';
import {
  type ComposerBlock,
  NEAR_LIMIT,
  newRequestId,
  sendable,
  sendProblem,
  WA_MAX_TEXT,
} from '../../lib/inbox/composer.ts';
import { pickDocument, pickPhotoOrVideo, readFile } from '../../lib/inbox/pick.ts';
import { messageRequestIds } from '../../lib/inbox/request-ids.ts';
import { onceAtATime } from '../../lib/nav/once.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { fonts, MAX_FONT_SCALE, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { contentColumn } from '../layout/column.ts';
import { Button } from '../ui/button.tsx';
import { ErrorText } from '../ui/error-text.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';
import { type AttachChoice, AttachMenu } from './attach-menu.tsx';

// R8, M0 decision 7b: the reply bar under a thread. Text, or one photo, video or document with a caption (7c, R15), inside
// the 24 h window, on a connected number; one Spectrum primary (Send). The paperclip opens the system picker; the chosen
// file shows as a chip above the box with a way to remove it, and the box becomes its caption. When it is off, one sentence says why and nothing can be typed. The api checks the same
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
  const { colors } = useTheme();
  const styles = useStyles();
  const { api } = useSession();
  const insets = useSafeAreaInsets();
  const keyboard = keyboardPadding(useKeyboardHeight(), insets.bottom);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<Attachment | null>(null);
  const [menu, setMenu] = useState(false);
  // One id per message while it is tried again; a new one when the text or file changed after a failure (M23-45).
  const ids = useRef(messageRequestIds(newRequestId)).current;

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

  const choose = (pick: () => Promise<Attachment | null>) => {
    setError(null);
    pick()
      .then((picked) => {
        if (!picked) return;
        const taken = takePicked(picked, file, (uri) => removePicked(uri));
        if ('problem' in taken) setError(t(`inbox.attach.error.${taken.problem}`));
        else {
          setFile(taken.file);
          ids.fresh(); // a different message from here on
        }
      })
      .catch(() => setError(t('inbox.attach.error.pick')));
  };
  const attach = () => {
    Keyboard.dismiss();
    setMenu(true);
  };
  // The system picker opens once the panel has slid away: two modals at once is refused on iOS.
  const chosen = (c: AttachChoice) => {
    setMenu(false);
    setTimeout(() => choose(c === 'gallery' ? pickPhotoOrVideo : pickDocument), 350);
  };

  const limit = file ? WA_MAX_CAPTION : WA_MAX_TEXT;
  const over = text.length > limit;
  const canSend = file ? !over : sendable(text);
  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    setError(null);
    try {
      const requestId = ids.idFor([chat.conversationId, text, file?.uri ?? '']);
      if (file) {
        const body = await readFile(file.uri);
        await api.sendMedia(
          projectId,
          chat.conversationId,
          { body, name: file.name },
          text,
          requestId,
        );
        removePicked(file.uri); // sent: the phone keeps no copy
        setFile(null);
      } else {
        await api.sendMessage(projectId, chat.conversationId, text, requestId);
      }
      setText('');
      ids.sent();
      onSent();
    } catch (e) {
      // The text, the file and the request id stay, so Send tries the same message again.
      setError(
        file
          ? t(`inbox.attach.error.${attachSendProblem(e)}`)
          : t(`inbox.composer.error.${sendProblem(e)}`),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.bar, { paddingBottom: keyboard }]}>
      <View style={[styles.col, contentColumn]}>
        {error ? <ErrorText text={error} /> : null}
        {file ? (
          <View style={styles.chip}>
            <Icon name="file" size={20} color={colors.inkMuted} />
            <View style={styles.flex}>
              <Text numberOfLines={1}>{file.name}</Text>
              {file.size !== null ? (
                <Text variant="label" tone="muted">
                  {formatSize(file.size)}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('inbox.attach.remove', { name: file.name })}
              disabled={busy}
              hitSlop={8}
              onPress={() => {
                removePicked(file.uri);
                setFile(null);
              }}
              style={styles.remove}
            >
              <Icon name="close" size={20} />
            </Pressable>
          </View>
        ) : null}
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('inbox.attach.label')}
            disabled={busy}
            onPress={attach}
            style={styles.clip}
          >
            <Icon name="attach" size={22} />
          </Pressable>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            placeholder={
              file ? t('inbox.attach.captionPlaceholder') : t('inbox.composer.placeholder')
            }
            placeholderTextColor={colors.inkMuted}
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
            disabled={!canSend}
            onPress={() => void once(send)}
          />
        </View>
        {over || text.length >= (file ? WA_MAX_CAPTION - 100 : NEAR_LIMIT) ? (
          <Text variant="label" tone="muted" accessibilityLiveRegion="polite">
            {over
              ? t('inbox.composer.tooLong', { n: text.length, max: limit })
              : t('inbox.composer.counter', { n: text.length, max: limit })}
          </Text>
        ) : null}
      </View>
      <AttachMenu visible={menu} onChoose={chosen} onClose={() => setMenu(false)} />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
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
      backgroundColor: colors.field,
      color: colors.ink,
      fontFamily: fonts.text,
      fontSize: 16,
      lineHeight: 22,
      textAlignVertical: 'top',
    },
    clip: {
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      padding: space[3],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.raised,
    },
    remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  }),
);
