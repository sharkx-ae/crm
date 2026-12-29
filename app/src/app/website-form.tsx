import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { FormSnippetResponse } from '../contracts/forms.ts';
import { integrationsStore, useIntegrations } from '../lib/data/integrations-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { getEnv } from '../lib/env.ts';
import { t } from '../lib/i18n/index.ts';
import { newFormKey } from '../lib/integrations/new-form-key.ts';
import {
  checkSites,
  formScript,
  MAX_SITES,
  sitesChanged,
  sitesToEdit,
} from '../lib/integrations/website.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { saveThen } from '../lib/nav/save-then.ts';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { fonts, MIN_TARGET, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

// Website form (M16 S4): the script to send to whoever runs the site, the site addresses that may send the form, and a new
// key. The script is the web's, character for character, and is plain text that can be selected.
export default function WebsiteFormRoute() {
  return (
    <RequireRoute path="/integrations">
      <Stack.Screen
        options={{ headerTitle: () => <ProjectTitle title={t('integrations.snippet.title')} /> }}
      />
      <Gate />
    </RequireRoute>
  );
}

function Gate() {
  const project = useProject();
  // A key with the project: another client project starts the form afresh (M23-20).
  if (project.status === 'ready' && project.project)
    return <Form key={project.project.id} projectId={project.project.id} />;
  return (
    <Screen edges={['bottom']}>
      {project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : (
        <LoadingState rows={3} />
      )}
    </Screen>
  );
}

function Form({ projectId }: { projectId: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const { version } = useIntegrations();
  const webUrl = getEnv().webUrl;
  const data = useResource(projectId, () => api.startWebsiteForm(projectId));
  const [sites, setSites] = useState<string[]>(['']);
  // What the server has: leaving with anything else on screen asks first (M23-25).
  const [saved, setSaved] = useState<string[]>([]);
  const [error, setError] = useState<{ index: number; text: string } | null>(null);
  const [once] = useState(onceAtATime); // a second tap before the screen is drawn again
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const loaded = useRef(false);
  const seen = useRef(version);
  const stillOpen = useStillOpen();

  const snippet = data.status === 'ready' ? data.data.snippet : undefined;

  // The first answer fills the list; later ones (a new key) must not wipe what the person is typing.
  useEffect(() => {
    if (snippet && !loaded.current) {
      loaded.current = true;
      setSites(sitesToEdit(snippet.origins));
      setSaved(snippet.origins);
    }
  }, [snippet]);
  useEffect(() => {
    if (seen.current !== version) {
      seen.current = version;
      void data.refresh();
    }
  }, [version, data.refresh]);
  // A new key: the script on screen is the new one at once, and the form is not started again for it (M23-35).
  const showKey = useRef<(next: FormSnippetResponse) => void>(() => undefined);
  showKey.current = (next) => {
    if (data.status === 'ready') data.setData({ ...data.data, snippet: next });
  };
  useEffect(
    () => newFormKey.subscribe((id, next) => id === projectId && showKey.current(next)),
    [projectId],
  );

  useLeaveGuard(snippet !== undefined && !saving && sitesChanged(sites, saved));

  const script = snippet && webUrl ? formScript(webUrl, snippet.key) : null;

  const share = () => {
    if (!script) return;
    void Share.share({ message: script, title: t('integrations.snippet.shareTitle') }).catch(
      () => undefined,
    );
  };

  const setSite = (i: number, value: string) => {
    setError(null);
    setSites((list) => list.map((x, j) => (j === i ? value : x)));
  };
  const remove = (i: number) =>
    setSites((list) => (list.length === 1 ? [''] : list.filter((_, j) => j !== i)));

  const save = async () => {
    if (saving) return;
    const check = checkSites(sites);
    if (!check.ok) {
      setError({
        index: check.index,
        text: t(
          check.reason === 'none'
            ? 'integrations.snippet.needOrigin'
            : 'integrations.snippet.needHttps',
        ),
      });
      return;
    }
    setSaving(true);
    setFailed(null);
    await saveThen({
      save: async () => {
        const result = await api.saveFormOrigins(projectId, check.origins);
        integrationsStore.bump(); // the cards show the form as connected
        // The form screen is what changed: its own refresh would start the form again and write one more audit line (M23-35).
        seen.current = integrationsStore.get().version;
        toast(t('integrations.snippet.saved'));
        if (!stillOpen()) return;
        setSites(sitesToEdit(result.origins));
        setSaved(result.origins);
      },
      stillOpen,
      leave: () => undefined, // the form stays: the script and the key are here too
      failed: t('integrations.snippet.saveFailed'),
      inSheet: setFailed,
      gone: alertGone(t('integrations.snippet.title')),
      end: () => setSaving(false),
    });
  };

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        snippet ? (
          <>
            {failed ? <Notice icon="alert" text={failed} /> : null}
            <Button
              variant="primary"
              label={saving ? t('integrations.snippet.saving') : t('integrations.snippet.save')}
              disabled={offline || saving}
              onPress={() => void once(save)}
            />
          </>
        ) : undefined
      }
    >
      {data.status === 'loading' ? <LoadingState rows={3} /> : null}
      {data.status === 'error' ? <ErrorState error={data.error} onRetry={data.reload} /> : null}
      {snippet ? (
        <>
          <Text tone="muted">{t('integrations.snippet.help')}</Text>
          <Card style={styles.code}>
            <Text variant="label" tone="muted">
              {t('integrations.snippet.script')}
            </Text>
            {script ? (
              <Text selectable style={styles.script} accessibilityLabel={script}>
                {script}
              </Text>
            ) : (
              <Notice icon="info" text={t('integrations.snippet.noWebUrl')} />
            )}
          </Card>
          <Button
            icon="share"
            label={t('integrations.snippet.share')}
            disabled={!script}
            onPress={share}
          />

          <Text variant="label" tone="muted">
            {t('integrations.snippet.origins')}
          </Text>
          <Text tone="muted">{t('integrations.snippet.originsHint')}</Text>
          <View style={styles.sites}>
            {sites.map((value, i) => (
              // The list is edited in place and has no ids: the position is the identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <View key={i} style={styles.site}>
                <View style={styles.field}>
                  <TextField
                    label={t('integrations.snippet.site', { n: i + 1 })}
                    value={value}
                    onChangeText={(v) => setSite(i, v)}
                    placeholder={t('integrations.snippet.placeholder')}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    error={error?.index === i ? error.text : null}
                    editable={!saving}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('integrations.snippet.removeSite', { n: i + 1 })}
                  accessibilityState={{ disabled: saving }}
                  hitSlop={6}
                  disabled={saving} // the answer fills the list again: a change made meanwhile would be lost
                  onPress={() => remove(i)}
                  style={[styles.trash, saving && styles.off]}
                >
                  <Icon name="trash" size={22} color={colors.inkMuted} />
                </Pressable>
              </View>
            ))}
          </View>
          {error && error.index >= sites.length ? <Notice icon="alert" text={error.text} /> : null}
          {sites.length < MAX_SITES ? (
            <Button
              icon="plus"
              label={t('integrations.snippet.addMore')}
              onPress={() => setSites((list) => [...list, ''])}
              disabled={saving}
            />
          ) : null}
          <Button
            label={t('integrations.snippet.rotate')}
            disabled={offline || saving}
            onPress={() => router.push({ pathname: '/website-key', params: { projectId } })}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  code: { gap: space[2] },
  // The script is code, left to right in every language, and wraps at the screen's edge instead of scrolling.
  script: { writingDirection: 'ltr', fontFamily: fonts.mono },
  sites: { gap: space[2] },
  site: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  field: { flex: 1 },
  trash: {
    minWidth: MIN_TARGET,
    minHeight: MIN_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.5 },
});
