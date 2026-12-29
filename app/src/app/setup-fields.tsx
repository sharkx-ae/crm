import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SetupFinished } from '../components/integrations/setup-finished.tsx';
import { SetupGate } from '../components/integrations/setup-gate.tsx';
import { SetupProblem } from '../components/integrations/setup-problem.tsx';
import { StepHead } from '../components/integrations/step-head.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { LeadFormsResponse } from '../contracts/hub.ts';
import { isStale } from '../lib/api/error.ts';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { setupStore, useSetup } from '../lib/data/setup-store.ts';
import { t } from '../lib/i18n/index.ts';
import { saveFailure, saveMappings, saveOutcome } from '../lib/integrations/save-mappings.ts';
import {
  type Mapping,
  mappingChanged,
  problemDetail,
  readMapping,
  type SetupPlatform,
  setupPlatformOf,
  targetLabel,
  targetOf,
} from '../lib/integrations/setup.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { MIN_TARGET, space } from '../theme/theme.ts';
import { themed, useTheme } from '../theme/theme-context.tsx';

// The last step of setting up a connection (M16 S3): one card per form, each question a row that opens a sheet of targets.
// "Skip for now" is allowed. Everything is saved with one press, one form after another; each form that could not be saved
// is named (in a message when the screen was left meanwhile).
export default function SetupFieldsRoute() {
  const {
    platform: raw,
    projectId: wanted,
    first,
  } = useLocalSearchParams<{
    platform: string;
    projectId?: string;
    first?: string;
  }>();
  const platform = setupPlatformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <SetupGate wanted={wanted}>
          {(projectId) => (
            <Fields projectId={projectId} platform={platform} first={first === '1'} />
          )}
        </SetupGate>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

function Fields({
  projectId,
  platform,
  first,
}: {
  projectId: string;
  platform: SetupPlatform;
  first: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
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
  const [saveProblem, setSaveProblem] = useState<{ title: string; error: unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const saving = useRef(false);
  const stored = useRef<Record<string, Mapping>>({});
  const latest = useRef(0);
  const stillOpen = useStillOpen();
  const unlock = useLeaveGuard(
    (forms ?? []).some((f) => {
      const was = stored.current[f.id] ?? {};
      return mappingChanged(was, drafts[f.id] ?? was);
    }),
  );
  useEffect(
    () => () => {
      setupStore.clear(); // the drafts are not kept after the screen closes
    },
    [],
  );

  const load = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    setProblem(null);
    setForms(null);
    try {
      const res = await api.connectedForms(projectId, platform);
      if (mine !== latest.current || !stillOpen()) return;
      stored.current = Object.fromEntries(res.forms.map((f) => [f.id, readMapping(f.mapping)]));
      setupStore.load(stored.current);
      setForms(res.forms);
    } catch (error) {
      if (mine !== latest.current || !stillOpen() || isStale(error)) return;
      setForms([]);
      setProblem({
        title: t('integrations.source.error.loadFields'),
        error,
        retry: () => void load(),
      });
    }
  }, [api, projectId, platform, stillOpen]);
  useEffect(() => {
    void load();
  }, [load]);

  const leave = () =>
    router.dismissTo({ pathname: '/integrations/[platform]', params: { platform, projectId } });
  // The end of the steps. A first setup says that the platform is connected, but only when that is so: without a form
  // nothing arrives, and the connector then says "Setup not finished". Google's forms appear with their first lead.
  const finish = () => {
    if (first && !problem && (platform === 'google' || (forms ?? []).length > 0)) {
      setFinished(true);
    } else leave();
  };

  const saveAll = async () => {
    if (saving.current || offline || !forms) return;
    saving.current = true;
    setBusy(true);
    setSaveProblem(null);
    // One save per form, in order, from a copy of the drafts taken now (M23-19). All are tried; the message names every
    // form that is not saved, and Save tries again.
    const res = await saveMappings({
      forms,
      drafts: setupStore.get().drafts,
      save: (id, mapping) => api.saveFormMapping(id, projectId, mapping),
      onSaved: (id, mapping) => {
        stored.current[id] = mapping; // saved: leaving after a later failure does not ask about this one
      },
    });
    saving.current = false;
    const open = stillOpen();
    if (open) setBusy(false);
    const outcome = saveOutcome(res, open);
    if (outcome === 'silent') return; // the session changed meanwhile: nothing to tell
    if (res.ok) {
      integrationsStore.bump();
      toast(t('integrations.source.mapping.saved'));
      if (!open) return;
      unlock(); // all saved: leaving does not ask
      finish();
      return;
    }
    const { names, error } = saveFailure(res.failed);
    const title = t('integrations.source.error.saveFields', { form: names });
    if (outcome === 'inline') {
      setSaveProblem({ title, error });
      return;
    }
    toast(`${title} ${problemDetail(error)}`, 'error');
    if (outcome !== 'gone') return;
    integrationsStore.bump();
    unlock(); // the form is gone and the others are saved: there is nothing left to save
    leave();
  };

  if (finished) {
    return (
      <Screen
        edges={['bottom']}
        footer={
          <Button
            variant="primary"
            label={t('integrations.wizard.done.button')}
            onPress={() => {
              unlock(); // skipped fields are let go
              leave();
            }}
          />
        }
      >
        <Stack.Screen
          options={{
            headerTitle: () => <ProjectTitle title={t(`integrations.platform.${platform}`)} />,
          }}
        />
        <SetupFinished platform={platform} />
      </Screen>
    );
  }

  const none = forms !== null && forms.length === 0 && !problem;
  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        forms && forms.length > 0 ? (
          <>
            {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
            <Button
              variant="primary"
              label={
                busy ? t('integrations.snippet.saving') : t('integrations.source.mapping.save')
              }
              disabled={offline || busy}
              onPress={() => void saveAll()}
            />
            <Button label={t('integrations.source.skip')} disabled={busy} onPress={finish} />
          </>
        ) : none ? (
          <Button variant="primary" label={t('integrations.setup.done')} onPress={finish} />
        ) : undefined
      }
    >
      <Stack.Screen
        options={{
          headerTitle: () => <ProjectTitle title={t('integrations.setup.name.fields')} />,
        }}
      />
      <StepHead platform={platform} step="fields" />
      {forms === null ? (
        <>
          <LoadingState rows={3} />
          <Text tone="muted">{t('integrations.source.loadingFields')}</Text>
        </>
      ) : null}
      {problem ? (
        <SetupProblem
          platform={platform}
          projectId={projectId}
          title={problem.title}
          error={problem.error}
          onRetry={problem.retry}
        />
      ) : null}
      {saveProblem ? (
        <SetupProblem
          platform={platform}
          projectId={projectId}
          title={saveProblem.title}
          error={saveProblem.error}
          onRetry={() => void saveAll()}
        />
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

const useStyles = themed((colors) =>
  StyleSheet.create({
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
  }),
);
