import { StyleSheet, View } from 'react-native';
import { initials, personColor } from '../../lib/design/avatar.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Text } from '../ui/text.tsx';

const SIZE = 24;

// The owner at the end of a lead card (M10 S4): a circle with their initials in Deep Void and their name, or
// "Unassigned" with a dashed circle. Same colour for the same person as on the web.
export function OwnerChip({
  ownerId,
  ownerName,
}: {
  ownerId: string | null;
  ownerName: string | null;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const large = useLargeText();
  const named = ownerId !== null && ownerName !== null;
  return (
    <View
      accessible
      accessibilityLabel={`${t('leads.detail.owner')}: ${named ? ownerName : t('leads.unassigned')}`}
      style={[styles.row, !large && styles.beside]}
    >
      {named ? (
        <View style={[styles.circle, { backgroundColor: personColor(ownerId, colors).fill }]}>
          <Text
            variant="label"
            style={[styles.letters, { color: personColor(ownerId, colors).ink }]}
          >
            {initials(ownerName)}
          </Text>
        </View>
      ) : (
        <View style={[styles.circle, styles.dashed]} />
      )}
      <Text variant="label" numberOfLines={large ? undefined : 1} style={styles.name}>
        {named ? ownerName : t('leads.unassigned')}
      </Text>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      flexShrink: 1,
    },
    // Beside the status pill it leaves the pill its room.
    beside: { maxWidth: '60%' },
    circle: {
      width: SIZE,
      height: SIZE,
      borderRadius: SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.inkFaint },
    letters: { fontSize: 10 },
    name: { flexShrink: 1 },
  }),
);
