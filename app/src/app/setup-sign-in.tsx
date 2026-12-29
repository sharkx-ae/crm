import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ConnectOnWeb } from '../components/integrations/connect-on-web.tsx';
import { SetupGate } from '../components/integrations/setup-gate.tsx';
import { StepHead } from '../components/integrations/step-head.tsx';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { SourceMark } from '../components/leads/source-mark.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { OfflineNotice } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { integrationsStore } from '../lib/data/integrations-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { reasonText } from '../lib/integrations/cards.ts';
import { type SetupPlatform, setupPlatformOf } from '../lib/integrations/setup.ts';
import {
  canSignInHere,
  nextStep,
  type Problem,
  problemOf,
  warnsNewKey,
} from '../lib/integrations/sign-in.ts';
import { runSignIn } from '../lib/integrations/sign-in-flow.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useMe, useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

// Step 1 of connecting a platform (M16 S2): which account to sign in with, then the platform's own page in the system
// browser. The code and the state never touch this screen: `runSignIn` holds them, and no parameter carries them.
export default function SetupSignInRoute() {
  const { platform: raw, projectId: wanted } = useLocalSearchParams<{
    platform: string;
    projectId?: string;
  }>();
  const platform = setupPlatformOf(String(raw ?? ''));
  return (
    <RequireRoute path="/integrations">
      {platform ? (
        <SetupGate wanted={wanted}>
          {(projectId) => <Load projectId={projectId} platform={platform} />}
        </SetupGate>
      ) : (
        <NotFoundScreen />
      )}
    </RequireRoute>
  );
}

// The api's answer decides, not the way here: whether signing in from the app is switched on, and whether this is a
// first sign-in or one again. It is read once, so nothing changes under a sign-in that is under way.
function Load({ projectId, platform }: { projectId: string; platform: SetupPlatform }) {
  const { api } = useSession();
  const hub = useResource(`${projectId}:${platform}:sign-in`, () => api.integrations(projectId));
  const card = hub.status === 'ready' ? hub.data.cards.find((c) => c.platform === platform) : null;
  if (card?.connectEnabled) {
    return (
      <SignIn
        projectId={projectId}
        platform={platform}
        kind={card.status === 'not_connected' ? 'connect' : 'reconnect'}
        enabled={hub.data?.phoneSignIn === true && canSignInHere(Platform.OS, Platform.Version)}
      />
    );
  }
  return (
    <Screen edges={['bottom']}>
      <Title platform={platform} kind="connect" />
      {hub.status === 'loading' ? <LoadingState rows={3} /> : null}
      {hub.status === 'error' ? <ErrorState error={hub.error} onRetry={hub.reload} /> : null}
      {hub.status === 'ready' ? (
        <EmptyState
          icon="plug"
          title={t(`integrations.platform.${platform}`)}
          body={reasonText(card?.reasonKey ?? null) ?? t('integrations.unknownPlatform')}
        />
      ) : null}
    </Screen>
  );
}

function Title({ platform, kind }: { platform: SetupPlatform; kind: 'connect' | 'reconnect' }) {
  const name = t(`integrations.platform.${platform}`);
  return (
    <Stack.Screen
      options={{
        headerTitle: () => (
          <ProjectTitle title={t(`integrations.signIn.title.${kind}`, { platform: name })} />
        ),
      }}
    />
  );
}

function SignIn({
  projectId,
  platform,
  kind,
  enabled,
}: {
  projectId: string;
  platform: SetupPlatform;
  kind: 'connect' | 'reconnect';
  enabled: boolean;
}) {
  const router = useRouter();
  const { api } = useSession();
  const { userId } = useMe();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const running = useRef(false); // a second tap before the screen is drawn again
  const onWeb = !enabled || problem?.onWeb === true;

  const start = async () => {
    if (running.current || offline) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    const outcome = await runSignIn({
      platform,
      projectId,
      userId,
      connect: () => api.startSignIn(projectId, platform),
      open: (url, returnTo) =>
        WebBrowser.openAuthSessionAsync(url, returnTo, { preferUniversalLinks: true }),
      complete: (body) => api.completeSignIn(platform, body),
    });
    running.current = false;
    // Signed out or another client project meanwhile: nothing is said and nothing opens.
    if (outcome.kind === 'ignored') {
      if (stillOpen()) setBusy(false);
      return;
    }
    const failed = problemOf(outcome);
    // The card has changed, or may have: an answer that was lost, or a switch that was turned off meanwhile.
    if (!failed || failed.lookAgain) integrationsStore.bump();
    if (!stillOpen()) {
      if (failed) toast(failed.text, 'error'); // the person went back meanwhile: still told
      return;
    }
    setBusy(false);
    if (failed) {
      setProblem(failed);
      return;
    }
    const next = nextStep(platform, kind);
    // In place of this step: Back goes to the connector, not to a sign-in that is done.
    router.replace({
      pathname: next.pathname,
      params: {
        platform,
        projectId,
        ...(next.step ? { step: next.step } : {}),
        ...(kind === 'connect' ? { first: '1' } : {}),
      },
    });
  };

  return (
    <Screen
      edges={['bottom']}
      header={offline ? <OfflineNotice /> : undefined}
      footer={
        onWeb ? undefined : (
          <>
            {offline ? <Text tone="muted">{t('integrations.offlineReason')}</Text> : null}
            <Button
              variant="primary"
              icon={problem ? undefined : 'out'}
              label={
                problem
                  ? t('common.retry')
                  : t('integrations.source.oauth.button', {
                      platform: t(`integrations.platform.${platform}`),
                    })
              }
              loading={busy}
              disabled={offline}
              accessibilityHint={offline ? t('integrations.offlineReason') : undefined}
              onPress={() => void start()}
            />
          </>
        )
      }
    >
      <Title platform={platform} kind={kind} />
      <View style={styles.head}>
        <StepHead platform={platform} step="signin" />
        <Text variant="title">{t('integrations.setup.name.signin')}</Text>
      </View>
      {problem ? (
        <>
          <Notice icon="alert" text={problem.text} />
          {problem.unchanged ? (
            <Text tone="muted">{t('integrations.signIn.unchanged')}</Text>
          ) : null}
        </>
      ) : (
        <>
          <View style={styles.mark}>
            <SourceMark source={platform} size={88} />
          </View>
          <Text>{t(`integrations.source.oauth.${platform}`)}</Text>
        </>
      )}
      {onWeb ? (
        <ConnectOnWeb projectId={projectId} kind={kind} />
      ) : (
        <>
          {warnsNewKey(platform, kind) ? (
            <Notice icon="alert" text={t('integrations.signIn.newKey')} />
          ) : null}
          {problem ? null : <Notice text={t('integrations.signIn.browser')} />}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space[2] },
  mark: { alignItems: 'center', padding: space[5] },
});
