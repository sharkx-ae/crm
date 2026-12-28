import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { Text } from '../ui/text.tsx';

// The chat header's title block (M10 S3): the name, the phone number under it (left out when the name already is the
// phone number), and "To {number}" for the WhatsApp number the chat is on. The system Back button stays. The system header
// does not grow with its title (44 pt on an iPhone, 32 on its side), so the lines are tight, and with larger text the phone
// number and the WhatsApp number share one line (M23-34). On its side a phone has room for two lines at the usual size only.
export function ChatTitle({
  name,
  phone,
  toNumber,
}: {
  name: string;
  /** The contact's phone number as shown; null when the name already is the number. */
  phone: string | null;
  toNumber: string | null;
}) {
  const { fontScale, height } = useWindowDimensions();
  const onItsSide = height < 480;
  const largest = onItsSide ? 1 : 1.3;
  const large = fontScale > 1 || onItsSide;
  const to = toNumber ? t('inbox.thread.to', { number: toNumber }) : null;
  const under = large ? [phone, to].filter(Boolean).join(' · ') : phone;
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={[name, phone, to].filter(Boolean).join('. ')}
      style={styles.box}
    >
      <Text
        variant="bodyStrong"
        numberOfLines={1}
        maxFontSizeMultiplier={largest}
        style={styles.name}
      >
        {name}
      </Text>
      {under ? (
        <Text
          variant="label"
          tone="muted"
          numberOfLines={1}
          maxFontSizeMultiplier={largest}
          style={styles.line}
        >
          {under}
        </Text>
      ) : null}
      {to && !large ? (
        <Text
          variant="label"
          tone="muted"
          numberOfLines={1}
          maxFontSizeMultiplier={largest}
          style={styles.line}
        >
          {to}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { maxWidth: 220 },
  name: { lineHeight: 18 },
  line: { lineHeight: 13 },
});
