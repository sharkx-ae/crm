import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { SetupGate } from '../components/integrations/setup-gate.tsx';
import { SetupProblem } from '../components/integrations/setup-problem.tsx';
import { StepHead } from '../components/integrations/step-head.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Text } from '../components/ui/text.tsx';
import type { GoogleWebhookResponse } from '../contracts/hub.ts';
import { isStale } from '../lib/api/error.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { fonts, space } from '../theme/theme.ts';

// Google: the one link and key to paste into each lead form in Google Ads (M16 S3). The key is a secret: it is read when
// this screen opens, shown here as text that can be selected and copied, and held only in this screen's own state, so it
// is gone from the app when the screen closes. It is never put in a store, a log or a route parameter.
export default function SetupWebhookRoute() {
  const {
    platform,
    projectId: wanted,
    first,
  } = useLocalSearchParams<{
    platform: string;
    projectId?: string;
    first?: string;
  }>();
  return (
    <RequireRoute path="/integrations">
      {platform === 'google' ? (
        <SetupGate wanted={wanted}>
          {(projectId) => <Webhook projectId={projectId} first={first} />}
        </SetupGate>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

function Webhook({ projectId, first }: { projectId: string; first?: string }) {
  const router = useRouter();
  const { api } = useSession();
  const offline = useOffline();
  const [info, setInfo] = useState<GoogleWebhookResponse | null>(null);
  const [problem, setProblem] = useState<{ error: unknown } | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    setInfo(null);
    try {
      setInfo(await api.googleWebhook(projectId));
    } catch (error) {
      if (!isStale(error)) setProblem({ error });
    }
  }, [api, projectId]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        <Button
          variant="primary"
          label={t('integrations.setup.next')}
          onPress={() =>
            router.push({
              pathname: '/setup-fields',
              params: { platform: 'google', projectId, ...(first ? { first } : {}) },
            })
          }
        />
      }
    >
      <Stack.Screen
        options={{
          headerTitle: () => <ProjectTitle title={t('integrations.setup.name.webhook')} />,
        }}
      />
      <StepHead platform="google" step="webhook" />
      <Text variant="section">{t('integrations.source.google.webhookTitle')}</Text>
      <Text tone="muted">{t('integrations.source.google.how')}</Text>
      {problem ? (
        <SetupProblem
          platform="google"
          projectId={projectId}
          title={t('integrations.source.error.loadWebhook')}
          error={problem.error}
          onRetry={() => void load()}
        />
      ) : info ? (
        <>
          {(
            [
              ['url', info.url],
              ['key', info.key],
            ] as const
          ).map(([k, value]) => (
            <Card key={k} style={styles.card}>
              <Text variant="label" tone="muted">
                {t(`integrations.source.google.${k}`)}
              </Text>
              <Text
                selectable
                style={styles.value}
                accessibilityLabel={`${t(`integrations.source.google.${k}`)}: ${value}`}
              >
                {value}
              </Text>
            </Card>
          ))}
          <Text tone="muted">{t('integrations.source.google.copyHint')}</Text>
          <Text tone="muted">{t('integrations.source.google.keyKept')}</Text>
          <Text tone="muted">{t('integrations.source.google.computer')}</Text>
        </>
      ) : (
        <>
          <LoadingState rows={2} />
          <Text tone="muted">{t('integrations.source.loadingWebhook')}</Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2] },
  // A link and a key are text for a machine: left to right in every language, wrapping at the screen edge.
  value: { writingDirection: 'ltr', fontFamily: fonts.mono },
});
