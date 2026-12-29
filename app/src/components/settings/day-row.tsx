import { Pressable, StyleSheet, Switch, View } from 'react-native';
import type { BusinessHoursDay } from '../../contracts/projects.ts';
import { t } from '../../lib/i18n/index.ts';
import { badDay, dayName } from '../../lib/settings/hours.ts';
import { layout, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';
import { Hairline } from '../ui/hairline.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

/** One weekday: its two times, the Open switch, and what is wrong with them. */
export function DayRow({
  day,
  first,
  disabled,
  onOpen,
  onTime,
}: {
  day: BusinessHoursDay;
  first: boolean;
  disabled: boolean;
  onOpen: (open: boolean) => void;
  onTime: (field: 'from' | 'to') => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const name = dayName(day.day);
  const bad = badDay(day);
  const time = (field: 'from' | 'to') => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('projectSettings.hours.at', {
        label: t(`projectSettings.hours.${field === 'from' ? 'opens' : 'closes'}`, { day: name }),
        time: day[field],
      })}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onTime(field)}
      style={[styles.time, field === 'to' && bad && styles.bad]}
    >
      <Text>{day[field]}</Text>
    </Pressable>
  );
  return (
    <View style={styles.row}>
      {first ? null : <Hairline start={layout.card} />}
      <Text style={styles.name}>{name}</Text>
      {day.open ? (
        <View style={styles.times}>
          {time('from')}
          <Text tone="muted">{t('projectSettings.hours.to')}</Text>
          {time('to')}
        </View>
      ) : (
        <Text tone="muted">{t('projectSettings.hours.closed')}</Text>
      )}
      <Switch
        value={day.open}
        onValueChange={onOpen}
        disabled={disabled}
        accessibilityLabel={t('projectSettings.hours.openToggle', { day: name })}
        trackColor={{ false: colors.switchOff, true: colors.accent }}
        thumbColor={colors.switchThumb}
      />
      {bad ? (
        <View accessibilityRole="alert" accessible style={styles.error}>
          <Icon name="alert" size={16} color={colors.danger} />
          <Text style={styles.flex}>{t('projectSettings.hours.timeError')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      // A closed day has one low line: it sits in the middle of the row.
      alignContent: 'center',
      gap: space[2],
      paddingHorizontal: layout.card,
      paddingVertical: space[2],
      minHeight: 56,
    },
    name: { flexGrow: 1, minWidth: 82 },
    times: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[1] },
    time: {
      minHeight: MIN_TARGET,
      minWidth: 60,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: space[2],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
    },
    bad: { borderColor: colors.danger },
    error: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: layout.icon },
    flex: { flex: 1 },
  }),
);
