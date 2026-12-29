import { Redirect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Switch, View } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Button } from '../components/ui/button.tsx';
import { Card } from '../components/ui/card.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { PushPrefs } from '../contracts/push.ts';
import { isSessionOver } from '../lib/api/error.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { t } from '../lib/i18n/index.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { currentStatus, disablePush, enablePush } from '../lib/push/device.ts';
import { PUSH_ENABLED } from '../lib/push/flag.ts';
import {
  deviceTimeZone,
  presetKeys,
  presetOf,
  type QuietPreset,
  withPreset,
} from '../lib/push/quiet-presets.ts';
import { actionFor, type PushStatus } from '../lib/push/status.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

// M4.4: this phone's notifications. Turn them on or off for this phone, pause all, and pick quiet hours from a few
// windows. A notification never carries a name or a message (the api builds it from a kind and ids).
function NotificationsScreen() {
  const { colors } = useTheme();
  const { api } = useSession();
  const toast = useToast();
  const prefs = useResource('notification-prefs', () => api.notificationPrefs());
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);

  useEffect(() => {
    void currentStatus()
      .then(setStatus)
      .catch(() => setStatus('unavailable'));
  }, []);

  const run = useCallback(async (job: () => Promise<PushStatus>) => {
    setBusy(true);
    try {
      setStatus(await job());
    } catch (e) {
      if (isSessionOver(e)) return;
      Alert.alert(t('notifications.failed'));
    } finally {
      setBusy(false);
    }
  }, []);

  const save = useCallback(
    async (next: PushPrefs) => {
      const before = prefs.data;
      prefs.setData(next);
      try {
        prefs.setData(await api.saveNotificationPrefs({ ...next, timezone: deviceTimeZone() }));
        toast(t('notifications.saved'));
      } catch (e) {
        if (isSessionOver(e)) return;
        if (before) prefs.setData(before);
        Alert.alert(t('notifications.failed'));
      }
    },
    [api, prefs, toast],
  );

  const action = status ? actionFor(status) : null;
  return (
    <Screen edges={['bottom']}>
      <Text>{t('notifications.intro')}</Text>
      {status === null || prefs.status === 'loading' ? <LoadingState rows={3} /> : null}
      {prefs.status === 'error' ? <ErrorState error={prefs.error} onRetry={prefs.reload} /> : null}
      {status !== null && prefs.status === 'ready' ? (
        <>
          <Card style={styles.card}>
            <Text variant="bodyStrong">{t(`notifications.status.${status}`)}</Text>
            {action ? (
              <Button
                label={t(`notifications.${action}`)}
                variant={action === 'turnOn' ? 'primary' : 'secondary'}
                loading={busy}
                onPress={() => {
                  if (action === 'turnOn') void once(() => run(() => enablePush(api)));
                  else if (action === 'turnOff') void once(() => run(() => disablePush(api)));
                  else void Linking.openSettings();
                }}
              />
            ) : null}
          </Card>
          <Card style={styles.card}>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t('notifications.pause')}</Text>
                <Text tone="muted">{t('notifications.pauseHint')}</Text>
              </View>
              <Switch
                value={prefs.data.muted}
                onValueChange={(muted) => void save({ ...prefs.data, muted })}
                accessibilityLabel={t('notifications.pause')}
                trackColor={{ false: colors.switchOff, true: colors.accent }}
                thumbColor={colors.switchThumb}
              />
            </View>
          </Card>
          <Card style={styles.card}>
            <Text variant="bodyStrong">{t('notifications.quiet.title')}</Text>
            <View style={styles.chips}>
              {presetKeys.map((key: QuietPreset) => (
                <Chip
                  key={key}
                  label={t(`notifications.quiet.${key}`)}
                  selected={presetOf(prefs.data) === key}
                  onPress={() => void save(withPreset(prefs.data, key))}
                />
              ))}
            </View>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

export default function Notifications() {
  if (!PUSH_ENABLED) return <Redirect href="/more" />; // push is off (lib/push/flag.ts): nothing to set here
  return (
    <RequireSession>
      <NotificationsScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  flex: { flex: 1, gap: space[1] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
