import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { SheetContent } from '../components/layout/sheet.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { Text } from '../components/ui/text.tsx';
import { type HoursPick, useHoursStore } from '../lib/data/hours-store.ts';
import { t } from '../lib/i18n/index.ts';
import { once } from '../lib/nav/once.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useProject } from '../lib/session/project-context.tsx';
import { findZones } from '../lib/settings/zone-search.ts';

// The time zone of the business hours (M17 S4): a list with search, only names the api accepts.
function ZoneSheet() {
  const target = useHoursStore();
  const project = useProject();
  const open = project.status === 'ready' ? project.project?.id : undefined;
  if (target?.kind !== 'zone' || (open && target.projectId !== open)) {
    return (
      <SheetContent title={t('projectSettings.hours.title')}>
        <Text tone="muted">{t('states.error.notFound')}</Text>
      </SheetContent>
    );
  }
  return <ZoneList target={target} />;
}

function ZoneList({ target }: { target: HoursPick }) {
  const router = useRouter();
  const [close] = useState(once);
  const [query, setQuery] = useState('');
  const found = useMemo(() => findZones(query, target.value), [query, target.value]);
  return (
    <SheetContent title={t('projectSettings.hours.timezone')} tall>
      <SearchField
        placeholder={t('projectSettings.hours.search')}
        value={query}
        onChangeText={setQuery}
      />
      {found.zones.map((zone) => (
        <OptionRow
          key={zone}
          title={zone}
          selected={zone === target.value}
          onPress={() =>
            close(() => {
              target.onPick(zone);
              router.back();
            })
          }
        />
      ))}
      {found.zones.length === 0 ? (
        <Text tone="muted">{t('projectSettings.hours.noZone')}</Text>
      ) : null}
      {found.more ? <Text tone="muted">{t('projectSettings.hours.moreZones')}</Text> : null}
    </SheetContent>
  );
}

export default function HoursZone() {
  return (
    <RequireRoute path="/settings/hours">
      <ZoneSheet />
    </RequireRoute>
  );
}
