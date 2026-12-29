import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useUpdatedAt } from '../../lib/data/updated-store.ts';
import { updatedWords, zoneWords } from '../../lib/format/zone.ts';
import { t } from '../../lib/i18n/index.ts';
import { useLargeText } from '../../lib/layout/use-large-text.ts';
import { mayOpen } from '../../lib/nav/menu.ts';
import { useAccess } from '../../lib/nav/use-access.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { layout, MIN_TARGET, radius, space, type ThemeName } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Hairline } from '../ui/hairline.tsx';
import { Icon } from '../ui/icon.tsx';
import { ListCard } from '../ui/list-row.tsx';
import { Section } from '../ui/section.tsx';
import { Text } from '../ui/text.tsx';

const THEMES: readonly ThemeName[] = ['light', 'dark'];

/**
 * The first group of Settings, for everyone (M24 S4): the theme of this phone, the time zone of the chosen client
 * project (staff change it in Business hours, a client user reads it) and when this phone last got the numbers.
 */
export function AppSettings() {
  const router = useRouter();
  const project = useProject();
  const { me, projectId } = useAccess();
  const open = project.status === 'ready' ? project.project : null;
  const updatedAt = useUpdatedAt(open?.id ?? null);
  return (
    <Section title={t('projectSettings.app.title')}>
      <ListCard>
        <ThemeChoice />
        {open ? (
          <Row
            label={t('projectSettings.app.timeZone')}
            value={zoneWords(open.timezone)}
            {...(mayOpen(me, '/settings/hours', projectId)
              ? {
                  onPress: () => router.push('/settings/hours'),
                  hint: t('projectSettings.row.hours'),
                }
              : {})}
          />
        ) : null}
        <Row
          label={t('projectSettings.app.updated')}
          value={
            open && updatedAt
              ? updatedWords(updatedAt, open.timezone)
              : t('projectSettings.app.notYet')
          }
        />
      </ListCard>
    </Section>
  );
}

// Two choices side by side; the chosen one has a check as well as the colour. One tap changes it, everywhere.
function ThemeChoice() {
  const { colors, chosen, setTheme } = useTheme();
  const styles = useStyles();
  const large = useLargeText();
  return (
    <View style={styles.theme}>
      <Text>{t('projectSettings.app.theme')}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('projectSettings.app.theme')}
        style={large ? styles.stack : styles.choices}
      >
        {THEMES.map((name) => {
          const on = chosen === name;
          const label = t(`projectSettings.app.${name}`);
          return (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => setTheme(name)}
              style={[styles.choice, !large && styles.half, on && styles.on]}
            >
              {on ? <Icon name="check" size={20} color={colors.accent} /> : null}
              <Text variant={on ? 'bodyStrong' : 'body'}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// A title and its value on one line; a row that opens something has an arrow.
function Row({
  label,
  value,
  onPress,
  hint,
}: {
  label: string;
  value: string;
  onPress?: () => void;
  hint?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const inside = (
    <>
      <Hairline start={layout.card} />
      <View style={styles.fact}>
        <Text>{label}</Text>
        <Text tone="muted" style={styles.value}>
          {value}
        </Text>
      </View>
      {onPress ? <Icon name="forward" size={20} color={colors.inkMuted} /> : null}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${value}`}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {inside}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row}>
      {inside}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    theme: { padding: layout.card, gap: layout.title },
    choices: { flexDirection: 'row', gap: layout.button },
    stack: { gap: layout.button },
    half: { flex: 1 },
    choice: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: layout.icon,
      paddingHorizontal: space[3],
      paddingVertical: space[2],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
    },
    on: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: layout.icon,
      paddingHorizontal: layout.card,
      paddingVertical: space[2],
    },
    pressed: { backgroundColor: colors.raised },
    fact: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      columnGap: layout.picture,
      rowGap: layout.line,
    },
    value: { flexShrink: 1 },
  }),
);
