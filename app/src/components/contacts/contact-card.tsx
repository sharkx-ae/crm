import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ContactRow } from '../../contracts/contacts.ts';
import { leadsText, peopleText, rowTitle } from '../../lib/contacts/view.ts';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { StatusLabel } from '../leads/status-label.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

// A person, or for a B2B client a company, in the Contacts list (M15 S2): initials in the person's colour, the name with
// the phone and email under it, then the latest status, how many leads and the last activity. The card opens the profile.
export const ContactCard = memo(function ContactCard({
  row,
  onPress,
}: {
  row: ContactRow;
  onPress: (row: ContactRow) => void;
}) {
  const styles = useStyles();
  const title = rowTitle(row);
  const phone = !row.company && row.name ? row.phoneDisplay : null;
  const email = row.company ? null : row.email;
  const people = row.company ? peopleText(row.company.people) : null;
  const facts = [
    leadsText(row.leadCount),
    row.lastActivityAt ? timeAgo(row.lastActivityAt) : null,
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        t('contacts.open', { name: title }),
        people,
        phone,
        email,
        row.latestStatus ? t(`leads.status.${row.latestStatus}`) : null,
        ...facts,
      ]
        .filter(Boolean)
        .join('. ')}
      onPress={() => onPress(row)}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <ContactAvatar row={row} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {title}
          </Text>
          {people ? <Text tone="muted">{people}</Text> : null}
          {phone ? <Text tone="muted">{phone}</Text> : null}
          {email ? (
            <Text tone="muted" numberOfLines={2}>
              {email}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.line} />
      <View style={styles.bottom}>
        {row.latestStatus ? <StatusLabel status={row.latestStatus} /> : <View />}
        <Text tone="muted">{facts.join(' · ')}</Text>
      </View>
    </Pressable>
  );
});

/** Initials in the person's colour; a building for a company; a dashed circle for someone with no name. */
function ContactAvatar({ row }: { row: ContactRow }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (row.company) {
    return (
      <View style={[styles.avatar, styles.company]}>
        <Icon name="building" size={20} color={colors.onAccent} />
      </View>
    );
  }
  if (!row.name) return <View style={[styles.avatar, styles.unnamed]} />;
  return (
    <View style={[styles.avatar, { backgroundColor: personColor(row.id, colors).fill }]}>
      <Text
        variant="bodyStrong"
        allowFontScaling={false}
        style={{ color: personColor(row.id, colors).ink }}
      >
        {initials(row.name)}
      </Text>
    </View>
  );
}

const SIZE = 40;
const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      flexGrow: 1,
      backgroundColor: colors.panel,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
      gap: space[2],
    },
    pressed: { backgroundColor: colors.hover },
    top: { flexDirection: 'row', gap: space[3] },
    flex: { flex: 1, justifyContent: 'center' },
    line: { height: 1, backgroundColor: colors.line },
    bottom: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space[2],
    },
    avatar: {
      width: SIZE,
      height: SIZE,
      borderRadius: SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    company: { borderRadius: 12, backgroundColor: colors.yan.mist },
    unnamed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lineStrong },
  }),
);
