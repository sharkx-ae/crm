import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ProjectHomeRow } from '../../contracts/projects.ts';
import { t } from '../../lib/i18n/index.ts';
import { count } from '../../lib/reports/numbers.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from '../ui/icon.tsx';
import { IconButton } from '../ui/icon-button.tsx';
import { Text } from '../ui/text.tsx';
import { ProjectIcon } from './project-icon.tsx';

/** "Dubai, Real estate", without the part that is missing. */
export const placeOf = (p: { city: string | null; industry: string | null }) =>
  [p.city, p.industry].filter(Boolean).join(', ');

// One client project (M19 S1): the whole card opens it, the button at the end opens its actions. The button lies beside
// the card's own touch area, never inside it, so a screen reader reaches both.
export const ClientCard = memo(function ClientCard({
  row,
  onOpen,
  onActions,
}: {
  row: ProjectHomeRow;
  onOpen: (id: string) => void;
  onActions: (id: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const toFix = row.integrations.filter(
    (i) => i.status === 'needs_attention' || i.status === 'broken',
  ).length;
  const place = placeOf(row);
  const leads = [
    ['days7', row.leads7d],
    ['days28', row.leads28d],
    ['allTime', row.leadsAll],
  ] as const;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          t('clients.open', { name: row.name }),
          place,
          ...leads.map(([key, n]) => t(`clients.spoken.${key}`, { n })),
          toFix ? t('clients.toFix', { n: toFix }) : null,
        ]
          .filter(Boolean)
          .join('. ')}
        onPress={() => onOpen(row.id)}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
      >
        <View style={styles.head}>
          <ProjectIcon project={row} size={44} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {row.name}
            </Text>
            {place ? <Text tone="muted">{place}</Text> : null}
          </View>
        </View>
        <View style={styles.numbers}>
          {leads.map(([key, n]) => (
            <View key={key} style={styles.number}>
              <Text variant="bodyStrong">{count(n)}</Text>
              <Text tone="muted">{t(`clients.leads.${key}`)}</Text>
            </View>
          ))}
        </View>
        {toFix ? (
          <View style={styles.fix}>
            <Icon name="alert" size={16} color={colors.accent} />
            <Text>{t('clients.toFix', { n: toFix })}</Text>
          </View>
        ) : null}
      </Pressable>
      <View style={styles.actions}>
        <IconButton
          icon="dots"
          label={t('clients.actionsFor', { name: row.name })}
          onPress={() => onActions(row.id)}
        />
      </View>
    </View>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.panel,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      overflow: 'hidden',
    },
    body: { padding: space[4], gap: space[3] },
    pressed: { backgroundColor: colors.hover },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      paddingEnd: MIN_TARGET - space[2],
    },
    flex: { flex: 1 },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
    // As wide as its number, so a large text size moves it to the next line instead of breaking "12,400" in two.
    number: { flexGrow: 1, minWidth: 80 },
    fix: {
      alignSelf: 'flex-start',
      minHeight: 26,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[2],
      paddingHorizontal: space[3],
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.accent,
    },
    actions: { position: 'absolute', top: space[2], end: space[2] },
  }),
);
