import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n/index.ts';
import { dayText } from '../../lib/leads/appointment.ts';
import { layout, MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';
import { Button } from '../ui/button.tsx';
import { ErrorText } from '../ui/error-text.tsx';
import { Text } from '../ui/text.tsx';

/**
 * A lead's appointment in the edit form (M24 S8): a day and a time, each opening its wheels, and Clear. The zone is the
 * client project's, and said under the two.
 */
export function AppointmentField({
  day,
  time,
  zone,
  error,
  disabled,
  onPick,
  onClear,
}: {
  day: string;
  time: string;
  zone: string;
  error: string | null;
  disabled: boolean;
  onPick: (part: 'day' | 'time') => void;
  onClear: () => void;
}) {
  const styles = useStyles();
  const select = (part: 'day' | 'time', shown: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('leads.edit.appointment')}. ${t(`leads.edit.${part}`)}${shown ? `: ${shown}` : ''}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPick(part)}
      style={[styles.select, part === 'day' && styles.day, error ? styles.bad : null]}
    >
      <Text tone={shown ? 'ink' : 'muted'}>{shown || t(`leads.edit.${part}`)}</Text>
    </Pressable>
  );
  return (
    <View style={styles.box}>
      <Text variant="label" tone="muted">
        {t('leads.edit.appointment')}
      </Text>
      <View style={styles.row}>
        {select('day', day ? dayText(day) : '')}
        {select('time', time)}
        {day || time ? (
          <Button
            label={t('leads.edit.clear')}
            fullWidth={false}
            disabled={disabled}
            onPress={onClear}
          />
        ) : null}
      </View>
      {error ? <ErrorText text={error} /> : null}
      <Text tone="muted">{t('leads.edit.appointmentHint', { zone })}</Text>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: { gap: space[2] },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: layout.icon },
    select: {
      minHeight: MIN_TARGET,
      minWidth: 88,
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: space[4],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.field,
    },
    day: { flexGrow: 2, minWidth: 136 },
    bad: { borderColor: colors.danger },
  }),
);
