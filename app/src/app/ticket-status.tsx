import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Icon } from '../components/ui/icon.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { TicketStatus } from '../contracts/tickets.ts';
import { ticketStore } from '../lib/data/ticket-store.ts';
import { t } from '../lib/i18n/index.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { saveThen } from '../lib/nav/save-then.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';
import { TICKET_STATUSES } from '../lib/support/status.ts';
import { useTheme } from '../theme/theme-context.tsx';

// Change status (M11 S3): three choices with the current one ticked. A tap saves, closes the sheet and says "Marked as
// resolved" (or the other status). If it fails the sheet stays open with a notice and the status does not change.
function StatusSheet() {
  const { colors } = useTheme();
  const { id, projectId, current } = useLocalSearchParams<{
    id: string;
    projectId: string;
    current: TicketStatus;
  }>();
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const [busy, setBusy] = useState<TicketStatus | null>(null);
  const [oneSave] = useState(onceAtATime);
  const close = useClose();
  const [error, setError] = useState<string | null>(null);

  const pick = async (status: TicketStatus) => {
    if (status === current) return close(); // the same status: nothing to save
    setBusy(status);
    setError(null);
    await saveThen({
      save: async () => {
        await api.setTicketStatus(id, { projectId, status });
        ticketStore.bump(); // the ticket and the list ask again
        toast(t(`support.statusSheet.markedAs.${status}`));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('support.statusSheet.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(null),
    });
  };

  return (
    <SheetContent title={t('support.statusSheet.title')} compact>
      {TICKET_STATUSES.map((status) => (
        <OptionRow
          key={status}
          title={t(`support.status.${status}`)}
          selected={status === current}
          disabled={offline || busy !== null}
          onPress={() => void oneSave(() => pick(status))}
          leading={
            status === current ? (
              <Icon name="check" size={20} color={colors.accent} />
            ) : (
              <View style={styles.blank} />
            )
          }
        />
      ))}
      {offline ? <Notice icon="offline" text={t('support.detail.offlineReason')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function TicketStatusSheet() {
  return (
    <RequireRoute path="/support" action="ticket.manage">
      <StatusSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({ blank: { width: 20, height: 20 } });
