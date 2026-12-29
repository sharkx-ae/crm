import { Pressable, StyleSheet, View } from 'react-native';
import type { ContactProfile } from '../../contracts/contacts.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { appointmentLabel } from '../../lib/leads/appointment.ts';
import { layout, MIN_TARGET } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { SourceTag, sourceName } from '../leads/source-tag.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Icon } from '../ui/icon.tsx';
import { IconButton } from '../ui/icon-button.tsx';
import { Text } from '../ui/text.tsx';

/** One lead of a person in their profile (M15 S3): source, age, campaign, the extra fields and the status. */
export function ProfileLead({
  lead,
  timeZone,
  onPress,
  line = false,
  edit,
}: {
  lead: ContactProfile['leads'][number];
  timeZone: string;
  onPress: () => void;
  /** Something stands above it in the same card: a hairline sets it apart. */
  line?: boolean;
  /** Edit this lead (M24 S8), when the person has several. It lies beside the row's touch area, never inside it. */
  edit?: { label: string; onPress: () => void };
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const large = useLargeText();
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
  const row = (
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
      {/* The status is top end, on the first line with the source (M24 S2); everything else has the whole width under
          them. With large text the status goes under the source, so neither is cut. */}
      <View style={[styles.head, large && styles.stack]}>
        <View style={large ? undefined : styles.source}>
          <SourceTag source={lead.source} answers={lead.answers} />
        </View>
        <StatusLabel status={lead.status} />
      </View>
      <View style={[styles.rest, edit && styles.restBesideEdit]}>
        <View style={styles.facts}>
          <Text tone="muted">{when}</Text>
          {lines.map((line) => (
            <Text key={line} tone="muted">
              {line}
            </Text>
          ))}
        </View>
        {/* Beside the pencil the arrow takes a box as high as it, at the bottom like it, so the two stand level. */}
        <View style={edit && styles.arrow}>
          <Icon name="forward" size={20} color={colors.inkMuted} />
        </View>
      </View>
    </Pressable>
  );
  return (
    <View style={[styles.outer, edit && styles.atBottom, line && styles.line]}>
      <View style={styles.open}>{row}</View>
      {edit ? <IconButton icon="edit" label={edit.label} onPress={edit.onPress} /> : null}
    </View>
  );
}

// A row of its card, never a box inside it (M24 S2): one hairline where the text starts, no second frame.
const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { minHeight: MIN_TARGET, justifyContent: 'center', gap: layout.line },
    // No gap beside the pencil: its 48 pt box already keeps the icon clear, and the source's name needs the room.
    outer: { flexDirection: 'row', alignItems: 'center' },
    open: { flex: 1 },
    line: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: layout.group },
    pressed: { backgroundColor: colors.hover },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: layout.icon },
    stack: { flexDirection: 'column' },
    source: { flex: 1, flexDirection: 'row' },
    rest: { flexDirection: 'row', alignItems: 'center', gap: layout.icon },
    facts: { flex: 1, gap: layout.line },
    atBottom: { alignItems: 'flex-end' },
    restBesideEdit: { minHeight: MIN_TARGET, alignItems: 'flex-start' },
    arrow: { height: MIN_TARGET, justifyContent: 'center', alignSelf: 'flex-end' },
  }),
);
