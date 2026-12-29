import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, isSessionOver } from '../lib/api/error.ts';
import { saveErrorMessage } from '../lib/api/error-message.ts';
import { isolated } from '../lib/contacts/view.ts';
import { contactStore } from '../lib/data/contact-store.ts';
import { leadStore } from '../lib/data/lead-store.ts';
import { useSheetLead } from '../lib/data/use-sheet-lead.ts';
import { t } from '../lib/i18n/index.ts';
import { answerLost } from '../lib/leads/edit.ts';
import { leadGone } from '../lib/leads/lead-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireLead } from '../lib/nav/require-lead.tsx';
import { useClose } from '../lib/nav/use-close.ts';
import { useLeaveInFront } from '../lib/nav/use-leave-in-front.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useSession } from '../lib/session/session-context.tsx';

const isNotFound = (e: unknown) => e instanceof ApiError && e.code === 'NOT_FOUND';

// Delete a lead (M24 S8), staff only, with the web's words and Cancel first. The contact and their chat stay. A lead
// that is already gone (a read says so too) ends the same way; the lead's page closes when it sees that.
function DeleteSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const close = useClose('/leads');
  const goBack = useLeaveInFront('/leads');
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const { lead: data, failed, error: loadError, reload } = useSheetLead('delete', id, projectId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [once] = useState(onceAtATime);
  const sent = useRef(false); // a second tap, also while the sheet slides away, sends nothing

  const removed = (epoch: number) => {
    sent.current = true;
    // After a change of client project or a sign-out nothing of before is said.
    if (epoch === leadStore.epoch()) toast(t('leads.toast.deleted'));
    leadGone(id, epoch);
    if (stillOpen()) goBack();
  };

  // Deleted elsewhere before the sheet could read it.
  const missing = !data && failed && isNotFound(loadError);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it is found to be gone
  useEffect(() => {
    if (missing) removed(leadStore.epoch());
  }, [missing]);

  const confirm = async () => {
    if (sent.current) return;
    setBusy(true);
    setError(null);
    const epoch = leadStore.epoch();
    try {
      await api.deleteLead(id, projectId);
      return removed(epoch);
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      // A lost answer, or a 404: look again, and only "not found" means it worked. A 404 alone is not enough: an api
      // without this route (before M24) answers the same, with the lead still there.
      if (isNotFound(e) || answerLost(e)) {
        try {
          await api.lead(id, projectId);
        } catch (again) {
          if (isSessionOver(again)) return;
          if (isNotFound(again)) return removed(epoch);
        }
        // It may still have worked: the lists ask again when they are next shown.
        contactStore.bump();
        leadStore.touch();
      }
      // The lead was not found, yet it may be there: "not found" would be the wrong thing to say.
      const failedText = t('common.saveFailed');
      const message = isNotFound(e) ? failedText : saveErrorMessage(e, failedText);
      if (!stillOpen()) return Alert.alert(t('leads.delete.title'), message);
      setError(message);
      setBusy(false);
    }
  };

  const lead = data?.lead;
  const name = lead ? (lead.name ?? lead.phoneDisplay ?? t('leads.detail.unnamed')) : null;
  return (
    <SheetContent
      title={t('leads.delete.title')}
      compact
      footer={
        <>
          <Button label={t('leads.delete.cancel')} disabled={busy} onPress={close} />
          <Button
            variant="danger"
            icon="trash"
            label={t(busy ? 'leads.delete.deleting' : 'leads.delete.confirm')}
            loading={busy}
            disabled={offline || !lead}
            onPress={() => void once(confirm)}
          />
        </>
      }
    >
      {name ? (
        <>
          <Text>{t('leads.delete.body', { name: isolated(name) })}</Text>
          <Text tone="muted">{t('leads.delete.stays')}</Text>
        </>
      ) : failed && !missing ? (
        <ErrorState error={loadError} onRetry={reload} />
      ) : (
        <LoadingState rows={2} />
      )}
      {offline ? <Notice icon="offline" text={t('leads.detail.offlineReason')} /> : null}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function LeadDelete() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  return (
    <RequireLead action="lead.delete" projectId={projectId}>
      <DeleteSheet />
    </RequireLead>
  );
}
