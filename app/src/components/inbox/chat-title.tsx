import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { Text } from '../ui/text.tsx';

// The chat header's title block (M10 S3): the name, the phone number under it (left out when the name already is the
// phone number), and "To {number}" for the WhatsApp number the chat is on. The system Back button stays.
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
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={[
        name,
        phone,
        toNumber ? t('inbox.thread.to', { number: toNumber }) : null,
      ]
        .filter(Boolean)
        .join('. ')}
      style={styles.box}
    >
      <Text variant="bodyStrong" numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {name}
      </Text>
      {phone ? (
        <Text variant="label" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {phone}
        </Text>
      ) : null}
      {toNumber ? (
        <Text variant="label" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {t('inbox.thread.to', { number: toNumber })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { maxWidth: 220 } });
