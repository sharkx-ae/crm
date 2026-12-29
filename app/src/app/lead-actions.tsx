import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { ListCard, ListRow } from '../components/ui/list-row.tsx';
import { useStoredLead } from '../lib/data/lead-store.ts';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { RequireLead } from '../lib/nav/require-lead.tsx';
import { useClose } from '../lib/nav/use-close.ts';

// The menu of a lead's page (M24 S8), staff only: Edit and Delete.
function ActionsSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const close = useClose();
  const lead = useStoredLead(id)?.lead;
  const [one] = useState(once);
  const open = (pathname: '/lead-edit' | '/lead-delete') =>
    one(() => router.replace({ pathname, params: { id, projectId } }));
  return (
    <SheetContent
      title={lead?.name ?? t('leads.row.menu')}
      compact
      footer={<Button label={t('common.cancel')} onPress={close} />}
    >
      <ListCard>
        <ListRow
          first
          action
          icon="edit"
          title={t('leads.row.edit')}
          onPress={() => open('/lead-edit')}
        />
        <ListRow
          action
          danger
          icon="trash"
          title={t('leads.row.delete')}
          onPress={() => open('/lead-delete')}
        />
      </ListCard>
    </SheetContent>
  );
}

export default function LeadActions() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  return (
    <RequireLead action="lead.update" projectId={projectId}>
      <ActionsSheet />
    </RequireLead>
  );
}
