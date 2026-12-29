import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ProjectIcon } from '../components/clients/project-icon.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { RequireSession } from '../lib/session/require-session.tsx';

/** From this many client projects the list is long: the sheet opens at its full height and stays there. */
const LONG_FROM = 6;

// Whoever has more than one client project chooses which one the tabs show (R6 wording; R17 lets a client user have
// several). A person with one project never gets here: the chip is not shown.
function PickerSheet() {
  const router = useRouter();
  const project = useProject();
  const [q, setQ] = useState('');
  const [first] = useState(once); // a second fast tap would also close the screen under the sheet
  const options = project.status === 'ready' ? project.options : [];
  const shown = useMemo(
    () => options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())),
    [options, q],
  );
  if (project.status !== 'ready')
    return (
      <SheetContent title={t('leads.picker.title')}>
        {project.status === 'error' ? (
          <ErrorState error={project.error} onRetry={project.reload} />
        ) : (
          <LoadingState rows={2} />
        )}
      </SheetContent>
    );
  return (
    <SheetContent title={t('leads.picker.title')} tall={options.length >= LONG_FROM}>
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
              leading={<ProjectIcon project={o} size={32} />}
              title={o.name}
              hint={[o.city, o.industry].filter(Boolean).join(' · ') || undefined}
              selected={project.project?.id === o.id}
              onPress={() =>
                first(() => {
                  if (project.project?.id !== o.id) project.select(o.id); // filters and held data reset with it
                  router.back();
                })
              }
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
