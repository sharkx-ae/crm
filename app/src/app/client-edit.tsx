import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { type Basics, BasicsFields } from '../components/clients/basics-fields.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { type ProjectDetail, projectCity } from '../contracts/projects.ts';
import { ApiError, isSessionOver } from '../lib/api/error.ts';
import { saveErrorMessage } from '../lib/api/error-message.ts';
import { conflictField, hasBasics } from '../lib/clients/form.ts';
import { clientsChanged } from '../lib/data/signal.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

const basicsOf = (p: ProjectDetail): Basics => ({
  name: p.name,
  city: projectCity.safeParse(p.city).data ?? 'Dubai',
  industry: p.industry ?? '',
});

// Edit a client project's name, city and industry (M19 S1). Fresh values are read each time it opens.
function EditClient() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const detail = useResource(id, () => api.project(id));
  if (detail.status === 'ready') return <EditForm project={detail.data} />;
  return (
    <Screen edges={['bottom']}>
      {detail.status === 'loading' ? (
        <LoadingState rows={3} />
      ) : (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      )}
    </Screen>
  );
}

function EditForm({ project: saved }: { project: ProjectDetail }) {
  const router = useRouter();
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const offline = useOffline();
  const [form, setForm] = useState(() => basicsOf(saved));
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(basicsOf(saved));
  const leave = useLeaveGuard(dirty);
  const stillOpen = useStillOpen();

  const save = async () => {
    if (!hasBasics(form)) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await api.updateClient({
        projectId: saved.id,
        name: form.name.trim(),
        city: form.city,
        industry: form.industry.trim(),
      });
      toast(t('clients.edit.saved', { name: next.name }));
      clientsChanged.bump();
      project.reload(); // the name is shown on every screen
      if (!stillOpen()) return;
      leave();
      router.back();
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      if (e instanceof ApiError && e.code === 'NOT_FOUND') {
        // Deleted on the web meanwhile: nothing left to edit, so back to the list, which asks again (M13 S2).
        toast(t('clients.gone'), 'error');
        clientsChanged.bump();
        if (!stillOpen()) return;
        leave();
        return router.back();
      }
      if (!stillOpen())
        return Alert.alert(
          t('clients.edit.title', { name: saved.name }),
          conflictField(e)
            ? t('clients.form.nameTaken')
            : saveErrorMessage(e, t('common.saveFailed')),
        );
      if (conflictField(e)) setTaken(true);
      else setNotice(saveErrorMessage(e, t('common.saveFailed')));
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
          {notice ? <Notice icon="alert" text={notice} /> : null}
          <Button
            variant="primary"
            label={t(busy ? 'common.saving' : 'common.saveChanges')}
            loading={busy}
            disabled={offline || !dirty || !hasBasics(form)}
            onPress={() => void once(save)}
          />
        </>
      }
    >
      <Stack.Screen options={{ title: t('clients.edit.title', { name: saved.name }) }} />
      <View style={styles.form}>
        <BasicsFields
          value={form}
          onChange={(patch) => {
            setForm((f) => ({ ...f, ...patch }));
            setTaken(false);
          }}
          disabled={busy}
          nameError={taken ? t('clients.form.nameTaken') : null}
        />
        <Text tone="muted">{t('clients.edit.description')}</Text>
      </View>
    </Screen>
  );
}

export default function EditClientRoute() {
  return (
    <RequireRoute path="/clients">
      <EditClient />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({ form: { gap: space[4] } });
