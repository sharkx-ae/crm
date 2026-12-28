import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ProjectGate } from '../components/integrations/project-gate.tsx';
import { SetupProblem } from '../components/integrations/setup-problem.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { LeadFormsResponse } from '../contracts/hub.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { setupStore, useSetup } from '../lib/data/setup-store.ts';
import { t } from '../lib/i18n/index.ts';
import { saveMappings } from '../lib/integrations/save-mappings.ts';
import {
  readMapping,
  type SetupPlatform,
  setupPlatformOf,
  stepLabel,
  targetLabel,
  targetOf,
} from '../lib/integrations/setup.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { colors, MIN_TARGET, space } from '../theme/theme.ts';

// The last step of setting up a connection (M16 S3): one card per form, each question a row that opens a sheet of targets.
// "Skip for now" is allowed. Everything is saved with one press, one form after another; the first failure stops and
// names the form.
export default function SetupFieldsRoute() {
  const { platform: raw } = useLocalSearchParams<{ platform: string }>();
  const platform = setupPlatformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <ProjectGate>
          {(projectId) => <Fields projectId={projectId} platform={platform} />}
        </ProjectGate>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

function Fields({ projectId, platform }: { projectId: string; platform: SetupPlatform }) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const { drafts } = useSetup();
  const [forms, setForms] = useState<LeadFormsResponse['forms'] | null>(null);
  const [problem, setProblem] = useState<{
    title: string;
    error: unknown;
    retry: () => void;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      setupStore.clear(); // the drafts are not kept after the screen closes
    };
  }, []);

  const load = useCallback(async () => {
    setProblem(null);
    setForms(null);
    try {
      const res = await api.connectedForms(projectId, platform);
      if (!alive.current) return;
      setupStore.load(Object.fromEntries(res.forms.map((f) => [f.id, readMapping(f.mapping)])));
      setForms(res.forms);
    } catch (error) {
      if (!alive.current) return;
      setForms([]);
      setProblem({
        title: t('integrations.source.error.loadFields'),
        error,
        retry: () => void load(),
      });
    }
  }, [api, projectId, platform]);
  useEffect(() => {
    void load();
  }, [load]);

  const leave = () =>
    router.dismissTo({ pathname: '/integrations/[platform]', params: { platform } });

  const saveAll = async () => {
    if (busy || !forms) return;
    setBusy(true);
    setProblem(null);
    // One save per form, in order, from a copy of the drafts taken now (M23-19); the first failure stops here and names the form.
    const res = await saveMappings({
      forms,
      drafts: setupStore.get().drafts,
      save: (id, mapping) => api.saveFormMapping(id, projectId, mapping),
    });
    if (!res.ok) {
      if (alive.current) {
        setBusy(false);
        setProblem({
          title: t('integrations.source.error.saveFields', { form: res.form.name }),
          error: res.error,
          retry: () => void saveAll(),
        });
      }
      return;
    }
    integrationsStore.bump();
    toast(t('integrations.source.mapping.saved'));
    if (alive.current) {
      setBusy(false);
      leave();
    }
  };

  const none = forms !== null && forms.length === 0 && !problem;
  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        forms && forms.length > 0 ? (
          <>
            <Button
              variant="primary"
              label={
                busy ? t('integrations.snippet.saving') : t('integrations.source.mapping.save')
              }
              disabled={offline || busy}
              onPress={() => void saveAll()}
            />
            <Button label={t('integrations.source.skip')} disabled={busy} onPress={leave} />
          </>
        ) : none ? (
          <Button variant="primary" label={t('integrations.setup.done')} onPress={leave} />
        ) : undefined
      }
    >
      <Stack.Screen options={{ title: t('integrations.setup.name.fields') }} />
      <Text tone="muted">{stepLabel(platform, 'fields')}</Text>
      {forms === null ? (
        <>
          <LoadingState rows={3} />
          <Text tone="muted">{t('integrations.source.loadingFields')}</Text>
        </>
      ) : null}
      {problem ? (
        <SetupProblem title={problem.title} error={problem.error} onRetry={problem.retry} />
      ) : null}
      {none ? (
        <EmptyState icon="inbox" title={t('integrations.source.mapping.none')} body="" />
      ) : null}
      {forms && forms.length > 0 ? (
        <Text tone="muted">{t('integrations.mapping.help')}</Text>
      ) : null}
      {forms?.map((f, i) => {
        const draft = drafts[f.id] ?? {};
        const questions = Object.keys(draft);
        return (
          <Card key={f.id} style={styles.card}>
            {forms.length > 1 ? (
              <Text tone="muted">
                {t('integrations.setup.formOf', { n: i + 1, total: forms.length })}
              </Text>
            ) : null}
            <Text variant="bodyStrong" numberOfLines={3}>
              {f.name}
            </Text>
            {questions.length === 0 ? (
              <Text tone="muted">{t('integrations.setup.noQuestions')}</Text>
            ) : null}
            {questions.map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                accessibilityLabel={`${q}. ${t('integrations.setup.questionTarget', { target: targetLabel(targetOf(draft, q)) })}`}
                disabled={busy}
                onPress={() => {
                  setupStore.choose({ formId: f.id, question: q });
                  router.push('/setup-target');
                }}
                style={styles.row}
              >
                <View style={styles.rowText}>
                  <Text numberOfLines={3}>{q}</Text>
                  <Text tone="muted">{targetLabel(targetOf(draft, q))}</Text>
                </View>
                <Icon name="forward" size={20} color={colors.inkMuted} />
              </Pressable>
            ))}
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2] },
  row: {
    minHeight: MIN_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[2],
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  rowText: { flex: 1, gap: 2 },
});
