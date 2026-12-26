import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { t } from '../../lib/i18n/index.ts';
import { colors, MIN_TARGET, space } from '../../theme/theme.ts';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// The person, shown as the web shows them everywhere they appear as a contact (M10 S9): initials in a circle at the
// start, then the phone and the email under each other with their icon, muted. The name is in the header above, so it
// is not repeated here. A missing line is left out; with neither, "No phone or email". Phone calls, email opens mail.
export function PersonBlock({
  seed,
  name,
  phone,
  phoneLabel,
  email,
}: {
  /** Picks the circle's colour; the same id gives the same colour on web and phone. */
  seed: string;
  name: string | null;
  phone: string | null;
  /** The phone as the web writes it. */
  phoneLabel: string | null;
  email: string | null;
}) {
  return (
    <View style={styles.block}>
      <View
        style={[styles.avatar, { backgroundColor: personColor(seed) }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Text variant="bodyStrong" tone="onAccent">
          {initials(name ?? phoneLabel ?? email ?? '')}
        </Text>
      </View>
      <View style={styles.lines}>
        {phone ? (
          <Line
            icon="phone"
            text={phoneLabel ?? phone}
            label={t('leads.detail.call', { phone: phoneLabel ?? phone })}
            url={`tel:${phone}`}
          />
        ) : null}
        {email ? (
          <Line
            icon="mail"
            text={email}
            label={t('leads.detail.emailTo', { email })}
            url={`mailto:${email}`}
          />
        ) : null}
        {!phone && !email ? <Text tone="muted">{t('leads.detail.noContact')}</Text> : null}
      </View>
    </View>
  );
}

function Line({
  icon,
  text,
  label,
  url,
}: {
  icon: IconName;
  text: string;
  label: string;
  url: string;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => void Linking.openURL(url)}
      style={styles.line}
    >
      <Icon name={icon} size={18} color={colors.inkMuted} />
      <Text tone="muted" numberOfLines={1} style={styles.flex}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  avatar: {
    width: MIN_TARGET,
    height: MIN_TARGET,
    borderRadius: MIN_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lines: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 40 },
  flex: { flex: 1 },
});
