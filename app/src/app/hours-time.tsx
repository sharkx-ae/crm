import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { NumberColumn } from '../components/settings/number-column.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { type HoursPick, useHoursStore } from '../lib/data/hours-store.ts';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useProject } from '../lib/session/project-context.tsx';
import { dayName, timeParts, timeValue } from '../lib/settings/hours.ts';
import { space } from '../theme/theme.ts';

// The time of one day (M17 S4): hours and minutes, no date picker package.
function TimeSheet() {
  const target = useHoursStore();
  const project = useProject();
  const open = project.status === 'ready' ? project.project?.id : undefined;
  // Opened by a link, or the client project changed: there is no form to write into.
  if (!target || target.kind === 'zone' || (open && target.projectId !== open)) {
    return (
      <SheetContent title={t('projectSettings.hours.title')}>
        <Text tone="muted">{t('states.error.notFound')}</Text>
      </SheetContent>
    );
  }
  return <TimePicker target={target} />;
}

function TimePicker({ target }: { target: HoursPick }) {
  const router = useRouter();
  const [close] = useState(once);
  const [time, setTime] = useState(() => timeParts(target.value));
  const [field, day] = target.kind.split(':');
  const value = timeValue(time.hour, time.minute);
  return (
    <SheetContent
      title={t(`projectSettings.hours.${field === 'from' ? 'opens' : 'closes'}`, {
        day: dayName(Number(day)),
      })}
      footer={
        <Button
          variant="primary"
          label={t('projectSettings.hours.set', { time: value })}
          onPress={() =>
            close(() => {
              target.onPick(value);
              router.back();
            })
          }
        />
      }
    >
      <View style={styles.wheels}>
        <NumberColumn
          label={t('projectSettings.hours.hour')}
          count={24}
          value={time.hour}
          onChange={(hour) => setTime((x) => ({ ...x, hour }))}
        />
        <Text variant="section">:</Text>
        <NumberColumn
          label={t('projectSettings.hours.minute')}
          count={60}
          value={time.minute}
          onChange={(minute) => setTime((x) => ({ ...x, minute }))}
        />
      </View>
    </SheetContent>
  );
}

export default function HoursTime() {
  return (
    <RequireRoute path="/settings/hours">
      <TimeSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  wheels: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space[3] },
});
