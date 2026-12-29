import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ProjectTitle } from '../../components/layout/project-title.tsx';
import { Screen } from '../../components/layout/screen.tsx';
import { Fresh } from '../../components/settings/fresh.tsx';
import { KeptProject } from '../../components/settings/kept-project.tsx';
import { SaveBar } from '../../components/settings/save-bar.tsx';
import { useSettingSave } from '../../components/settings/use-setting-save.ts';
import { Notice } from '../../components/states/notice.tsx';
import { OfflineNotice } from '../../components/states/offline-banner.tsx';
import { Icon } from '../../components/ui/icon.tsx';
import { Text } from '../../components/ui/text.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { type BusinessType, businessType } from '../../contracts/projects.ts';
import { contactStore } from '../../lib/data/contact-store.ts';
import { projectSettingsChanged } from '../../lib/data/signal.ts';
import { t } from '../../lib/i18n/index.ts';
import { RequireRoute } from '../../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { radius, space } from '../../theme/theme.ts';
import { themed, useTheme } from '../../theme/theme-context.tsx';

// Client type (M17 S4, R16): B2B or B2C. It only changes how Contacts groups people.
function ClientType({ projectId }: { projectId: string }) {
  const { api } = useSession();
  return (
    <Fresh id={projectId} load={() => api.project(projectId)}>
      {(data) => <ClientTypeForm projectId={projectId} initial={data.businessType} />}
    </Fresh>
  );
}

function ClientTypeForm({ projectId, initial }: { projectId: string; initial: BusinessType }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const dirty = value !== saved;
  const leave = useLeaveGuard(dirty);
  const { busy, notice, save } = useSettingSave(
    t('projectSettings.clientType.title'),
    dirty,
    () => {
      leave();
      router.back();
    },
  );

  const submit = () =>
    void save(async () => {
      const next = await api.updateBusinessType({ projectId, businessType: value });
      contactStore.bump(); // Contacts groups the people anew
      projectSettingsChanged.bump();
      toast(t('projectSettings.saved'));
      if (!stillOpen()) return;
      setSaved(next.businessType);
      setValue(next.businessType);
    });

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
            onSave={submit}
            onDiscard={() => setValue(saved)}
          />
        ) : undefined
      }
    >
      <Text tone="muted">{t('projectSettings.clientType.help')}</Text>
      {[...businessType.options].reverse().map((option) => {
        const title = t(`projectSettings.clientType.option.${option}`);
        const about = t(`projectSettings.clientType.about.${option}`);
        const on = value === option;
        return (
          // Not OptionRow: it cuts the explanation after two lines.
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={`${title}. ${about}`}
            accessibilityState={{ selected: on, disabled: busy }}
            disabled={busy}
            onPress={() => setValue(option)}
            style={[styles.option, on && styles.on]}
          >
            <View style={styles.flex}>
              <Text variant="bodyStrong">{title}</Text>
              <Text tone="muted">{about}</Text>
            </View>
            {on ? <Icon name="check" size={22} color={colors.accent} /> : null}
          </Pressable>
        );
      })}
      <Notice icon="info" text={t('projectSettings.clientType.safe')} />
    </Screen>
  );
}

export default function ClientTypeRoute() {
  return (
    <RequireRoute path="/settings/client-type">
      <Stack.Screen
        options={{
          headerTitle: () => <ProjectTitle title={t('projectSettings.clientType.title')} />,
        }}
      />
      <KeptProject>{(projectId) => <ClientType projectId={projectId} />}</KeptProject>
    </RequireRoute>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    option: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.lineStrong,
      paddingHorizontal: space[4],
      paddingVertical: space[3],
    },
    on: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
    flex: { flex: 1 },
  }),
);
