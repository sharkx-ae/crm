import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { useLeadsQuery } from '../lib/data/leads-query.tsx';
import { t } from '../lib/i18n/index.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';

// Staff choose which client project the tabs show (R6 wording). A client user never gets here: it has one.
function PickerSheet() {
  const router = useRouter();
  const project = useProject();
  const { clear } = useLeadsQuery();
  const [q, setQ] = useState('');
  const options = project.status === 'ready' ? project.options : [];
  const shown = useMemo(
    () => options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())),
    [options, q],
  );
  if (project.status !== 'ready') return null;
  return (
    <SheetContent title={t('leads.picker.title')}>
      {options.length === 0 ? (
        <EmptyState
          icon="leads"
          title={t('leads.picker.noneTitle')}
          body={t('leads.picker.noneBody')}
        />
      ) : (
        <>
          <SearchField value={q} onChangeText={setQ} placeholder={t('leads.picker.search')} />
          {shown.length === 0 ? (
            <EmptyState icon="search" title={t('leads.picker.noMatch')} body={q} />
          ) : null}
          {shown.map((o) => (
            <OptionRow
              key={o.id}
              title={o.name}
              hint={[o.city, o.industry].filter(Boolean).join(' · ') || undefined}
              selected={project.project?.id === o.id}
              onPress={() => {
                if (project.project?.id !== o.id) {
                  project.select(o.id);
                  clear(); // another client project: its own filters start clean
                }
                router.back();
              }}
            />
          ))}
        </>
      )}
    </SheetContent>
  );
}

export default function ProjectPicker() {
  return (
    <RequireSession>
      <PickerSheet />
    </RequireSession>
  );
}
