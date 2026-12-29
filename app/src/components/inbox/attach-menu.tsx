import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { contentColumn } from '../layout/column.ts';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// What the paperclip opens, laid out as WhatsApp does it: a panel rising from the bottom over a dimmed screen, with a
// row of round coloured buttons, each with its name under it. Tap outside, the back button or Cancel closes it. The
// choice is handed back to the composer, which opens the system picker once this panel has gone.
export type AttachChoice = 'gallery' | 'document';

const CHOICES: {
  id: AttachChoice;
  icon: IconName;
  color: 'blue' | 'violet';
  label: 'inbox.attach.document' | 'inbox.attach.gallery';
}[] = [
  { id: 'document', icon: 'file', color: 'violet', label: 'inbox.attach.document' },
  { id: 'gallery', icon: 'image', color: 'blue', label: 'inbox.attach.gallery' },
];

export function AttachMenu({
  visible,
  onChoose,
  onClose,
}: {
  visible: boolean;
  onChoose: (choice: AttachChoice) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[styles.panel, { paddingBottom: insets.bottom + space[5] }]}
        >
          <View style={[styles.column, contentColumn]}>
            <View style={styles.grabber} />
            <View style={styles.row}>
              {CHOICES.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityLabel={t(c.label)}
                  onPress={() => onChoose(c.id)}
                  style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
                >
                  <View style={[styles.circle, { backgroundColor: colors.yan[c.color] }]}>
                    <Icon name={c.icon} size={26} color={colors.onAccent} />
                  </View>
                  <Text variant="label" tone="muted" numberOfLines={2} style={styles.name}>
                    {t(c.label)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
    panel: {
      backgroundColor: colors.panel,
      borderTopStartRadius: radius.panel,
      borderTopEndRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      paddingTop: space[3],
      paddingHorizontal: space[5],
    },
    column: { gap: space[5] },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.lineStrong,
    },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[6] },
    choice: { width: 84, alignItems: 'center', gap: space[2], minHeight: MIN_TARGET },
    pressed: { opacity: 0.7 },
    circle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: { textAlign: 'center', letterSpacing: 0, textTransform: 'none' },
  }),
);
