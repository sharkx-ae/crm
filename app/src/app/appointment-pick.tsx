import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { NumberColumn } from '../components/settings/number-column.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { type AppointmentPick, useAppointmentPick } from '../lib/data/appointment-store.ts';
import { t } from '../lib/i18n/index.ts';
import { dayText, dayValue, daysInMonth, monthText } from '../lib/leads/appointment.ts';
import { RequireLead } from '../lib/nav/require-lead.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { timeParts, timeValue } from '../lib/settings/hours.ts';
import { space } from '../theme/theme.ts';

// The day or the time of a lead's appointment (M24 S8), chosen on wheels as in Business hours: no date picker package.
function PickSheet() {
  const target = useAppointmentPick();
  const project = useProject();
  const open = project.status === 'ready' ? project.project?.id : undefined;
  // Opened by a link, or the client project changed: there is no form to write into.
  if (!target || (open && target.projectId !== open)) {
    return (
      <SheetContent title={t('leads.edit.appointment')} compact>
        <Text tone="muted">{t('states.error.notFound')}</Text>
      </SheetContent>
    );
  }
  return target.part === 'day' ? <DayPicker target={target} /> : <TimePicker target={target} />;
}

/** The one button of both sheets: it hands the value to the form and closes, once. */
function SetButton({
  target,
  value,
  text,
}: {
  target: AppointmentPick;
  value: string;
  text: string;
}) {
  const close = useClose();
  return (
    <Button
      variant="primary"
      label={t('leads.edit.set', { value: text })}
      onPress={() => {
        target.onPick(value);
        close();
      }}
    />
  );
}

function DayPicker({ target }: { target: AppointmentPick }) {
  const [start] = useState(() => {
    const [year = 2026, month = 1, day = 1] = target.value.split('-').map(Number);
    return { year, month, day };
  });
  const [date, setDate] = useState(start);
  // A day that this month does not have becomes its last one.
  const days = daysInMonth(date.year, date.month);
  const day = Math.min(date.day, days);
  const value = dayValue(date.year, date.month, day);
  const firstYear = start.year - 2;
  return (
    <SheetContent
      title={t('leads.edit.appointment')}
      compact
      footer={<SetButton target={target} value={value} text={dayText(value)} />}
    >
      <View style={styles.wheels}>
        <NumberColumn
          label={t('leads.edit.day')}
          first={1}
          count={days}
          value={day}
          onChange={(next) => setDate((d) => ({ ...d, day: next }))}
        />
        <NumberColumn
          label={t('leads.edit.month')}
          first={1}
          count={12}
          format={monthText}
          value={date.month}
          onChange={(month) => setDate((d) => ({ ...d, month }))}
        />
        <NumberColumn
          label={t('leads.edit.year')}
          first={firstYear}
          count={8}
          format={String}
          value={date.year}
          onChange={(year) => setDate((d) => ({ ...d, year }))}
        />
      </View>
    </SheetContent>
  );
}

function TimePicker({ target }: { target: AppointmentPick }) {
  const [time, setTime] = useState(() => timeParts(target.value));
  const value = timeValue(time.hour, time.minute);
  return (
    <SheetContent
      title={t('leads.edit.appointment')}
      compact
      footer={<SetButton target={target} value={value} text={value} />}
    >
      <View style={styles.wheels}>
        <NumberColumn
          label={t('leads.edit.hour')}
          count={24}
          value={time.hour}
          onChange={(hour) => setTime((x) => ({ ...x, hour }))}
        />
        <Text variant="section">:</Text>
        <NumberColumn
          label={t('leads.edit.minute')}
          count={60}
          value={time.minute}
          onChange={(minute) => setTime((x) => ({ ...x, minute }))}
        />
      </View>
    </SheetContent>
  );
}

export default function AppointmentPickRoute() {
  return (
    <RequireLead action="lead.update">
      <PickSheet />
    </RequireLead>
  );
}

const styles = StyleSheet.create({
  wheels: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space[2] },
});
