import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { t } from '../../lib/i18n/index.ts';
import { MIN_TARGET, space } from '../../theme/theme.ts';
import { useTheme } from '../../theme/theme-context.tsx';
import { Icon, type IconName } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';
import { useToast } from '../ui/toast.tsx';

// The person, shown as the web shows them everywhere they appear as a contact (M10 S9): initials in a circle at the
// start, then the phone and the email under each other with their icon, muted. The name is in the header above, so it
// is not repeated here. A missing line is left out; with neither, "No phone or email". Phone calls, email opens mail.
export function PersonBlock({
  seed,
  name,
  phone,
  phoneLabel,
  email,
  title,
  trailing,
}: {
  /** Picks the circle's colour; the same id gives the same colour on web and phone. */
  seed: string;
  name: string | null;
  phone: string | null;
  /** The phone as the web writes it. */
  phoneLabel: string | null;
  email: string | null;
  /** The name above the phone and email, where the header does not say it already (a contact's profile, M15). */
  title?: string;
  /** A control at the end of the block. */
  trailing?: ReactNode;
}) {
  const look = personColor(seed, useTheme().colors);
  return (
    <View style={[styles.block, title ? styles.top : null]}>
      <View
        style={[styles.avatar, { backgroundColor: look.fill }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Text variant="bodyStrong" style={{ color: look.ink }} allowFontScaling={false}>
          {initials(name ?? phoneLabel ?? email ?? '')}
        </Text>
      </View>
      <View style={styles.lines}>
        {title ? <Text variant="section">{title}</Text> : null}
        {phone ? (
          <Line
            icon="phone"
            text={phoneLabel ?? phone}
            label={t('leads.detail.call', { phone: phoneLabel ?? phone })}
            url={`tel:${phone}`}
            linked={Boolean(title)}
          />
        ) : null}
        {email ? (
          <Line
            icon="mail"
            text={email}
            label={t('leads.detail.emailTo', { email })}
            url={`mailto:${email}`}
            linked={Boolean(title)}
          />
        ) : null}
        {!phone && !email ? <Text tone="muted">{t('leads.detail.noContact')}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

function Line({
  icon,
  text,
  label,
  url,
  linked,
}: {
  icon: IconName;
  text: string;
  label: string;
  url: string;
  /** Drawn as a link and never cut, on a profile; muted on a lead (M10 S9). */
  linked: boolean;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  // A tablet has no phone app, and mail may not be set up: the tap says so instead of doing nothing.
  const open = () => Linking.openURL(url).catch(() => toast(t('leads.detail.openFailed'), 'error'));
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => void open()}
      style={[styles.line, linked && styles.target]}
    >
      <Icon name={icon} size={18} color={linked ? colors.link : colors.inkMuted} />
      <Text
        tone={linked ? 'link' : 'muted'}
        numberOfLines={linked ? undefined : 2}
        style={styles.flex}
      >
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
  top: { alignItems: 'flex-start' },
  lines: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 40 },
  target: { minHeight: MIN_TARGET },
  flex: { flex: 1 },
});
