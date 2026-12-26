import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { errorMessage } from '../lib/api/error-message.ts';
import { leadStore, useStoredLead } from '../lib/data/lead-store.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useSession } from '../lib/session/session-context.tsx';

// Staff and the client's own users (R16): the owner is an active user of the client project (the api sends them in
// `owners`), or nobody.
function AssignSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const data = useStoredLead(id);
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return null;
  const current = owner === undefined ? data.lead.ownerId : owner;
  const changed = owner !== undefined && owner !== data.lead.ownerId;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.assignLead(id, { projectId, ownerId: current });
      leadStore.patch(id, res.lead);
      toast(t('leads.assign.saved'));
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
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
          onPress={save}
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
