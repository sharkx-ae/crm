import { StyleSheet, View } from 'react-native';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { t } from '../../lib/i18n/index.ts';
import { fileSize } from '../../lib/inbox/bubble.ts';
import { radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// R15: a stored video, voice note or document, and the "too large" state. The phone plays no video or audio and opens
// no document in v1: that needs a media player or a file preview, which are new dependencies and M0 decision 8. The
// row says what the file is and sends the person to the web portal, never to a blank box. The file name is customer
// content: shown, never logged.
export function MessageFile({ message, tooLarge }: { message: WaChatMessage; tooLarge: boolean }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const kind = t(`inbox.type.${message.type}`);
  const name = message.file?.name?.trim() || t('inbox.file.unnamed');
  const caption = message.text?.trim() || '';
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Icon name="file" size={24} color={colors.inkMuted} />
        </View>
        <View style={styles.main}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {message.type === 'document' ? name : kind}
          </Text>
          <Text tone="muted" numberOfLines={1}>
            {[
              message.type === 'document' ? kind : null,
              message.file ? fileSize(message.file.size) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </View>
      <Text tone="muted">{tooLarge ? t('inbox.file.tooLarge') : t('inbox.media.openOnWeb')}</Text>
      {caption ? <Text>{caption}</Text> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    wrap: { gap: space[2] },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
    icon: {
      width: 44,
      height: 44,
      borderRadius: radius.control,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
    },
    main: { flex: 1, gap: 2 },
  }),
);
