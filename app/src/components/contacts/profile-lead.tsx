import { Pressable, StyleSheet, View } from 'react-native';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { appointmentLabel } from '../../lib/leads/appointment.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceTag, sourceName } from '../leads/source-tag.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** One lead of a person in their profile (M15 S3): source, age, campaign, the extra fields and the status. */
export function ProfileLead({
  lead,
  timeZone,
  onPress,
}: {
  lead: ContactProfile['leads'][number];
  timeZone: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const when = timeAgo(lead.createdAt);
  const extras = [
    ['services', lead.services],
    ['product', lead.product],
    ['appointment', appointmentLabel(lead.appointmentAt, timeZone)],
  ] as const;
  const lines = [
    lead.campaign,
    ...extras.map(([k, v]) => (v?.trim() ? `${t(`contacts.profile.${k}`)}: ${v}` : null)),
  ].filter((x): x is string => Boolean(x));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        t('contacts.profile.openLead'),
        sourceName(lead.source),
        when,
        ...lines,
        t(`leads.status.${lead.status}`),
      ].join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.box, pressed && styles.pressed]}
    >
      <View style={styles.body}>
        <View style={styles.facts}>
          <View style={styles.wrap}>
            <SourceTag source={lead.source} answers={lead.answers} />
            <Text tone="muted">{when}</Text>
          </View>
          {lines.map((line) => (
            <Text key={line} tone="muted">
              {line}
            </Text>
          ))}
        </View>
        <StatusLabel status={lead.status} />
      </View>
      <Icon name="forward" size={20} color={colors.inkMuted} />
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      padding: space[3],
      borderRadius: radius.control,
      backgroundColor: colors.hover,
    },
    pressed: { backgroundColor: colors.raised },
    // The pill sits at the end; with large text it moves under the facts instead of squeezing them.
    body: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
    facts: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: space[1] },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  }),
);
