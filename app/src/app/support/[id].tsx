import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Screen } from '../../components/layout/screen.tsx';
import { EmptyState } from '../../components/states/empty-state.tsx';
import { ErrorState } from '../../components/states/error-state.tsx';
import { LoadingState } from '../../components/states/loading-state.tsx';
import { TicketStatusPill } from '../../components/support/ticket-status.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Card } from '../../components/ui/card.tsx';
import { Text } from '../../components/ui/text.tsx';
import { ApiError } from '../../lib/api/error.ts';
import { useTicketVersion } from '../../lib/data/ticket-store.ts';
import { useResource } from '../../lib/data/use-resource.ts';
import { timeAgo } from '../../lib/format/time-ago.ts';
import { t } from '../../lib/i18n/index.ts';
import { useClose } from '../../lib/nav/use-close.ts';
import { useOffline } from '../../lib/net/use-offline.ts';
import { RequireSession } from '../../lib/session/require-session.tsx';
import { useMe, useSession } from '../../lib/session/session-context.tsx';
import { canChangeStatus } from '../../lib/support/status.ts';
import { space } from '../../theme/theme.ts';

// One ticket (M11 S2, S3). A client user reads it; staff also see the client project and who changed the status, and have
// Change status as the one primary button. A ticket that is not theirs (404) is "not available", whoever asks.
function TicketScreen() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const close = useClose();
  const me = useMe();
  const { api } = useSession();
  const offline = useOffline();
  const data = useResource(`${id}|${projectId}`, () => api.ticket(id, projectId));

  // Back from the status sheet: ask again.
  const version = useTicketVersion();
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current !== version) {
        seen.current = version;
        void data.refresh();
      }
    }, [version, data.refresh]),
  );

  const missing =
    data.status === 'error' && data.error instanceof ApiError && data.error.status === 404;
  const staff = canChangeStatus(me.role);
  const detail = data.status === 'ready' ? data.data : null;

  const footer =
    detail && staff ? (
      <>
        {offline ? (
          <Text tone="muted" style={styles.center}>
            {t('support.detail.offlineReason')}
          </Text>
        ) : null}
        <Button
          variant="primary"
          label={t('support.detail.changeStatus')}
          disabled={offline}
          onPress={() =>
            router.push({
              pathname: '/ticket-status',
              params: { id, projectId, current: detail.ticket.status },
            })
          }
        />
      </>
    ) : missing ? (
      <Button label={t('support.detail.back')} onPress={close} />
    ) : undefined;

  return (
    <Screen edges={['bottom']} footer={footer}>
      {data.status === 'loading' ? <LoadingState rows={3} /> : null}
      {missing ? (
        <EmptyState icon="alert" title={t('support.detail.notAvailable')} body="" />
      ) : data.status === 'error' ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : null}
      {detail ? (
        <>
          <View style={styles.title}>
            <Text variant="section" accessibilityRole="header">
              {detail.ticket.subject}
            </Text>
            <TicketStatusPill status={detail.ticket.status} />
          </View>
          <Card style={styles.card}>
            {detail.view === 'staff' ? (
              <View style={styles.row}>
                <Text variant="label" tone="muted">
                  {t('support.detail.project')}
                </Text>
                <Text>{detail.ticket.projectName}</Text>
              </View>
            ) : null}
            <Text tone="muted">
              {t('support.detail.raisedBy', {
                name: detail.ticket.createdByName ?? t('support.formerUser'),
              })}
              {' · '}
              {timeAgo(detail.ticket.createdAt)}
            </Text>
            {detail.ticket.statusChangedAt ? (
              <Text tone="muted">
                {detail.view === 'staff' && detail.statusChangedByName
                  ? t('support.detail.changedBy', {
                      name: detail.statusChangedByName,
                      time: timeAgo(detail.ticket.statusChangedAt),
                    })
                  : t('support.detail.changed', { time: timeAgo(detail.ticket.statusChangedAt) })}
              </Text>
            ) : null}
          </Card>
          <Card style={styles.card}>
            <Text variant="label" tone="muted">
              {t('support.detail.message')}
            </Text>
            <Text selectable>{detail.message}</Text>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

export default function Ticket() {
  return (
    <RequireSession>
      <TicketScreen />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  title: { gap: space[2] },
  card: { gap: space[2] },
  row: { gap: space[1] },
  center: { textAlign: 'center' },
});
