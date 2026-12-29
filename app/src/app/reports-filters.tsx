import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { SourceMark } from '../components/leads/source-mark.tsx';
import { sourceName } from '../components/leads/source-tag.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { leadStatus, source } from '../contracts/common.ts';
import { NO_CAMPAIGN } from '../contracts/reports.ts';
import { reportsStore, useReportsStore } from '../lib/data/reports-store.ts';
import { t } from '../lib/i18n/index.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { campaignLabel } from '../lib/reports/campaign.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { space } from '../theme/theme.ts';

/** A long campaign list shows this many matches; typing narrows it. */
const MAX_SHOWN = 50;
/** The search field appears when there is something to search. */
const SEARCH_FROM = 6;

// Filters (M18 S1): platform, lead status and campaign. The choice is kept as a draft and applied by the one primary
// button, so the report is asked for once, not at every tap. The campaign list comes from the last answer of the api.
const labelOf = (value: string) =>
  campaignLabel(value, {
    none: t('reports.filters.noCampaign'),
    unnamed: (tail) => t('reports.dim.unnamedCampaign', { tail }),
  });

function FiltersSheet() {
  const close = useClose();
  const { choice, campaigns } = useReportsStore();
  const [draft, setDraft] = useState({
    source: choice.source,
    status: choice.status,
    campaign: choice.campaign,
  });
  const [search, setSearch] = useState('');

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter(
      (c) => !q || labelOf(c).toLowerCase().includes(q) || c.toLowerCase().includes(q),
    );
  }, [campaigns, search]);
  const dirty = draft.source !== null || draft.status !== null || draft.campaign !== null;

  const apply = () => {
    reportsStore.setFilters(draft);
    close();
  };

  return (
    <SheetContent
      title={t('reports.filters.title')}
      tall={campaigns.length >= SEARCH_FROM}
      footer={<Button variant="primary" label={t('reports.filters.done')} onPress={apply} />}
    >
      <Group label={t('reports.filters.source')}>
        <Chip
          label={t('reports.filters.allSources')}
          selected={draft.source === null}
          onPress={() => setDraft({ ...draft, source: null })}
        />
        {source.options.map((s) => (
          <Chip
            key={s}
            label={sourceName(s)}
            leading={<SourceMark source={s} size={20} />}
            selected={draft.source === s}
            onPress={() => setDraft({ ...draft, source: draft.source === s ? null : s })}
          />
        ))}
      </Group>
      <Group label={t('reports.filters.status')}>
        <Chip
          label={t('reports.filters.allStatuses')}
          selected={draft.status === null}
          onPress={() => setDraft({ ...draft, status: null })}
        />
        {leadStatus.options.map((s) => (
          <Chip
            key={s}
            label={t(`leads.status.${s}`)}
            selected={draft.status === s}
            onPress={() => setDraft({ ...draft, status: draft.status === s ? null : s })}
          />
        ))}
      </Group>
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('reports.filters.campaign')}
        </Text>
        {campaigns.length >= SEARCH_FROM ? (
          <TextField
            label={t('reports.filters.searchCampaigns')}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
        ) : null}
        {!search.trim() ? (
          <>
            <OptionRow
              title={t('reports.filters.allCampaigns')}
              selected={draft.campaign === null}
              onPress={() => setDraft({ ...draft, campaign: null })}
            />
            <OptionRow
              title={t('reports.filters.noCampaign')}
              selected={draft.campaign === NO_CAMPAIGN}
              onPress={() => setDraft({ ...draft, campaign: NO_CAMPAIGN })}
            />
          </>
        ) : null}
        {matches.slice(0, MAX_SHOWN).map((c) => (
          <OptionRow
            key={c}
            title={labelOf(c)}
            selected={draft.campaign === c}
            onPress={() => setDraft({ ...draft, campaign: c })}
          />
        ))}
        {search.trim() && matches.length === 0 ? (
          <Text tone="muted">{t('reports.filters.noMatch')}</Text>
        ) : null}
      </View>
      {dirty ? (
        <Button
          label={t('reports.filters.clear')}
          onPress={() => setDraft({ source: null, status: null, campaign: null })}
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

export default function ReportsFiltersRoute() {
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
