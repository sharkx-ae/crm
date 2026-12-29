import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { leadStore } from '../lib/data/lead-store.ts';
import { useSheetLead } from '../lib/data/use-sheet-lead.ts';
import { t } from '../lib/i18n/index.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { saveThen } from '../lib/nav/save-then.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';

// Staff and the client's own users (R16): the owner is an active user of the client project (the api sends them in
// `owners`), or nobody.
function AssignSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const { lead: data, failed, error: loadError, reload } = useSheetLead('assign', id, projectId);
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [once] = useState(onceAtATime);
  const [error, setError] = useState<string | null>(null);

  if (!data) {
    return (
      <SheetContent title={t('leads.assign.title')}>
        {failed ? <ErrorState error={loadError} onRetry={reload} /> : <LoadingState rows={2} />}
      </SheetContent>
    );
  }
  const current = owner === undefined ? data.lead.ownerId : owner;
  const changed = owner !== undefined && owner !== data.lead.ownerId;

  const save = async () => {
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        const res = await api.assignLead(id, { projectId, ownerId: current });
        leadStore.patch(id, res.lead);
        toast(t('leads.assign.saved'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('leads.assign.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <SheetContent
      title={t('leads.assign.title')}
      footer={
        <Button
          variant="primary"
          label={busy ? t('leads.assign.saving') : t('leads.assign.save')}
          loading={busy}
          disabled={!changed}
          onPress={() => void once(save)}
        />
      }
    >
      <OptionRow
        title={t('leads.assign.unassigned')}
        selected={current === null}
        onPress={() => setOwner(null)}
      />
      {data.owners.map((o) => (
        <OptionRow
          key={o.id}
          title={o.name}
          selected={current === o.id}
          onPress={() => setOwner(o.id)}
        />
      ))}
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

export default function LeadAssign() {
  return (
    <RequireSession>
      <AssignSheet />
    </RequireSession>
  );
}
