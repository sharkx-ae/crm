import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { ApiError } from '../../lib/api/error.ts';
import { saveErrorMessage } from '../../lib/api/error-message.ts';
import { integrationsStore } from '../../lib/data/integrations-store.ts';
import { getEnv } from '../../lib/env.ts';
import { t } from '../../lib/i18n/index.ts';
import type { SetupPlatform } from '../../lib/integrations/setup.ts';
import {
  canSignInHere,
  failureText,
  nextStep,
  warnsNewKey,
} from '../../lib/integrations/sign-in.ts';
import { type Outcome, runSignIn } from '../../lib/integrations/sign-in-flow.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useMe, useSession } from '../../lib/session/session-context.tsx';
import { space } from '../../theme/theme.ts';
import { Notice } from '../states/notice.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Text } from '../ui/text.tsx';

/** What a failed try says, or null when there is nothing to tell. */
function problemOf(outcome: Outcome): string | null {
  if (outcome.kind === 'cancelled') return t('integrations.signIn.cancelled');
  if (outcome.kind === 'notStarted') return t('integrations.signIn.notStarted');
  if (outcome.kind === 'failed') return failureText(outcome.reason);
  if (outcome.kind !== 'error') return null;
  const reason = outcome.error instanceof ApiError ? outcome.error.details?.reason : undefined;
  return typeof reason === 'string'
    ? failureText(reason)
    : saveErrorMessage(outcome.error, t('integrations.source.failed'));
}

// Connect and Reconnect on a connector's screen (M16 S2). `enabled` is the api's word that signing in from the app is
// switched on; an older phone cannot do it safely either (M20 S4). Both then go to the web.
export function SignIn({
  projectId,
  platform,
  kind,
  enabled,
  offline,
}: {
  projectId: string;
  platform: SetupPlatform;
  kind: 'connect' | 'reconnect';
  enabled: boolean;
  offline: boolean;
}) {
  const router = useRouter();
  const { api } = useSession();
  const { userId } = useMe();
  const stillOpen = useStillOpen();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false); // a second tap before the screen is drawn again
  const name = t(`integrations.platform.${platform}`);

  if (!enabled || !canSignInHere(Platform.OS, Platform.Version)) {
    const { webUrl } = getEnv();
    return (
      <View style={styles.box}>
        <Text tone="muted">
          {t(
            kind === 'connect'
              ? 'integrations.hub.connectOnWeb'
              : 'integrations.hub.reconnectOnWeb',
          )}
        </Text>
        {webUrl ? (
          <Button
            label={t('integrations.signIn.onWeb')}
            onPress={() => void Linking.openURL(`${webUrl}/p/${projectId}/integrations`)}
          />
        ) : null}
      </View>
    );
  }

  const start = async () => {
    if (running.current) return;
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
    if (outcome.kind === 'connected') integrationsStore.bump();
    if (!stillOpen()) return;
    setBusy(false);
    // Signed out or another client project meanwhile: nothing is said and nothing opens.
    if (outcome.kind === 'ignored') return;
    setProblem(problemOf(outcome));
    if (outcome.kind !== 'connected') return;
    setAsked(false);
    const next = nextStep(platform, kind);
    router.push({
      pathname: next.pathname,
      params: { platform, projectId, ...(next.step ? { step: next.step } : {}) },
    });
  };

  if (!asked) {
    return (
      <Button
        variant="primary"
        label={t(`integrations.signIn.${kind}`)}
        disabled={offline}
        accessibilityHint={offline ? t('integrations.offlineReason') : undefined}
        onPress={() => setAsked(true)}
      />
    );
  }
  return (
    <View style={styles.box}>
      <Card style={styles.box}>
        <Text>{t(`integrations.source.oauth.${platform}`)}</Text>
        {warnsNewKey(platform, kind) ? (
          <Notice icon="alert" text={t('integrations.signIn.newKey')} />
        ) : null}
        <Text tone="muted">{t('integrations.signIn.browser')}</Text>
      </Card>
      {problem ? <Notice icon="alert" text={problem} /> : null}
      <Button
        variant="primary"
        label={
          problem ? t('common.retry') : t('integrations.source.oauth.button', { platform: name })
        }
        loading={busy}
        disabled={offline}
        accessibilityHint={offline ? t('integrations.offlineReason') : undefined}
        onPress={() => void start()}
      />
      {offline ? <Text tone="muted">{t('integrations.offlineReason')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[3] } });
