import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { SourceMark } from '../components/leads/source-mark.tsx';
import { sourceName } from '../components/leads/source-tag.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { Text } from '../components/ui/text.tsx';
import { type LeadFilters, NO_FILTERS, useLeadsQuery } from '../lib/data/leads-query.tsx';
import { t } from '../lib/i18n/index.ts';
import { count } from '../lib/reports/numbers.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useMe } from '../lib/session/session-context.tsx';
import { space } from '../theme/theme.ts';

const PRESETS: LeadFilters['received'][] = ['all', 'last7', 'last30'];
const PRESET_LABEL = {
  all: 'leads.filters.allTime',
  last7: 'leads.filters.last7',
  last30: 'leads.filters.last30',
} as const;

// Filters apply as they are chosen (the list behind the sheet follows); the one primary button just closes it and
// says how many leads the filters give.
function FiltersSheet() {
  const router = useRouter();
  const me = useMe();
  const { filters, set, page } = useLeadsQuery();
  const staff = me.role !== 'client';
  const dirty =
    filters.source !== NO_FILTERS.source || filters.owner !== null || filters.received !== 'all';
  return (
    <SheetContent
      title={t('leads.filters.title')}
      footer={
        <Button
          variant="primary"
          label={t('leads.filters.show', { n: count(page.total) })}
          onPress={() => router.back()}
        />
      }
    >
      {page.sources.length > 0 ? (
        <Group label={t('leads.filters.source')}>
          {page.sources.map((s) => (
            <Chip
              key={s}
              label={sourceName(s)}
              leading={<SourceMark source={s} size={20} />}
              selected={filters.source === s}
              onPress={() => set({ source: filters.source === s ? null : s })}
            />
          ))}
        </Group>
      ) : null}
      {staff ? (
        <Group label={t('leads.filters.owner')}>
          <Chip
            label={t('leads.filters.anyone')}
            selected={filters.owner === null}
            onPress={() => set({ owner: null })}
          />
          <Chip
            label={t('leads.filters.unassigned')}
            selected={filters.owner === 'unassigned'}
            onPress={() => set({ owner: 'unassigned' })}
          />
          {page.owners.map((o) => (
            <Chip
              key={o.id}
              label={o.name}
              selected={filters.owner === o.id}
              onPress={() => set({ owner: o.id })}
            />
          ))}
        </Group>
      ) : null}
      <Group label={t('leads.filters.received')}>
        {PRESETS.map((p) => (
          <Chip
            key={p}
            label={t(PRESET_LABEL[p])}
            selected={filters.received === p}
            onPress={() => set({ received: p })}
          />
        ))}
      </Group>
      {dirty ? (
        <Button
          label={t('leads.filters.clear')}
          onPress={() => set({ source: null, owner: null, received: 'all' })}
        />
      ) : null}
    </SheetContent>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

export default function LeadFiltersRoute() {
  return (
    <RequireSession>
      <FiltersSheet />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
