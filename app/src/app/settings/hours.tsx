import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { DayRow } from '../../components/settings/day-row.tsx';
import { Fresh } from '../../components/settings/fresh.tsx';
import { KeptProject } from '../../components/settings/kept-project.tsx';
import { SaveBar } from '../../components/settings/save-bar.tsx';
import { useSettingSave } from '../../components/settings/use-setting-save.ts';
import { WebsiteCard } from '../../components/settings/website-card.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { ListCard } from '../../components/ui/list-row.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import type { ProjectDetail } from '../../contracts/projects.ts';
import { hoursStore } from '../../lib/data/hours-store.ts';
import { projectSettingsChanged } from '../../lib/data/signal.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import {
  copyToWeekdays,
  type Hours,
  hoursChanged,
  hoursOf,
  hoursRequest,
  patchDay,
} from '../../lib/settings/hours.ts';
import { websiteChanged } from '../../lib/settings/website.ts';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { themed } from '../../theme/theme-context.tsx';

// Business hours and website (M17 S4). Two forms, each with its own unsaved values and its own Save.
function BusinessHours({ projectId }: { projectId: string }) {
  const { api } = useSession();
  return (
    <Fresh id={projectId} load={() => api.project(projectId)}>
      {(data) => <HoursScreen projectId={projectId} initial={data} />}
    </Fresh>
  );
}

function HoursScreen({ projectId, initial }: { projectId: string; initial: ProjectDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [saved, setSaved] = useState<Hours>(() => hoursOf(initial));
  const [form, setForm] = useState<Hours>(saved);
  const [savedSite, setSavedSite] = useState(initial.website);
  const [site, setSite] = useState(initial.website ?? '');
  const dirty = hoursChanged(form, saved);
  const leave = useLeaveGuard(dirty || websiteChanged(site, savedSite));
  const back = () => {
    leave();
    router.back();
  };
  const { busy, notice, save } = useSettingSave(t('projectSettings.hours.title'), dirty, back);
  const request = hoursRequest(projectId, form);

  // The sheets write into this form; nothing may hold it after the screen is gone.
  useEffect(() => () => hoursStore.clear(), []);

  const submit = () => {
    if (!request) return;
    const zoneMoved = form.timezone !== saved.timezone;
    void save(async () => {
      const next = hoursOf(await api.updateBusinessHours(request));
      projectSettingsChanged.bump();
      toast(t('projectSettings.saved'));
      // A new time zone moves every time shown in the app: read the project again before the person goes back.
      if (zoneMoved) project.reload();
      if (!stillOpen()) return;
      setSaved(next);
      setForm(next);
    });
  };

  const pickZone = () => {
    hoursStore.set({
      projectId,
      kind: 'zone',
      value: form.timezone,
      onPick: (timezone) => setForm((f) => ({ ...f, timezone })),
    });
    router.push('/hours-zone');
  };
  const pickTime = (day: number, field: 'from' | 'to') => {
    const current = form.days.find((d) => d.day === day);
    if (!current) return;
    hoursStore.set({
      projectId,
      kind: `${field}:${day}`,
      value: current[field],
      onPick: (value) =>
        setForm((f) => ({ ...f, days: patchDay(f.days, day, { [field]: value }) })),
    });
    router.push('/hours-time');
  };

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        dirty ? (
          <SaveBar
            dirty={dirty}
            busy={busy}
            notice={notice}
            invalid={!request}
            onSave={submit}
            onDiscard={() => setForm(saved)}
          />
        ) : undefined
      }
    >
      <WebsiteCard
        projectId={projectId}
        value={site}
        saved={savedSite}
        onChange={setSite}
        onSaved={(next) => {
          setSavedSite(next);
          setSite(next ?? '');
        }}
        onMissing={back}
      />
      <View style={styles.zone}>
        <Text variant="label" tone="muted">
          {t('projectSettings.hours.timezone')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('projectSettings.hours.at', {
            label: t('projectSettings.hours.timezone'),
            time: form.timezone,
          })}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={pickZone}
          style={styles.select}
        >
          <Text style={styles.flex}>{form.timezone}</Text>
          <Icon name="down" size={20} />
        </Pressable>
        <Text tone="muted">{t('projectSettings.hours.timezoneHint')}</Text>
      </View>
      <ListCard>
        {form.days.map((d, i) => (
          <DayRow
            key={d.day}
            day={d}
            first={i === 0}
            disabled={busy}
            onOpen={(open) => setForm((f) => ({ ...f, days: patchDay(f.days, d.day, { open }) }))}
            onTime={(field) => pickTime(d.day, field)}
          />
        ))}
      </ListCard>
      <Button
        label={t('projectSettings.hours.copyWeekdays')}
        disabled={busy}
        onPress={() => setForm((f) => ({ ...f, days: copyToWeekdays(f.days) }))}
      />
    </Screen>
  );
}

export default function HoursRoute() {
  return (
    <RequireRoute path="/settings/hours">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('projectSettings.hours.title')} /> }}
      />
      <KeptProject>{(projectId) => <BusinessHours projectId={projectId} />}</KeptProject>
    </RequireRoute>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    zone: { gap: space[2] },
    select: {
      minHeight: MIN_TARGET,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      paddingHorizontal: space[4],
      paddingVertical: space[3],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      backgroundColor: colors.field,
    },
    flex: { flex: 1 },
  }),
);
