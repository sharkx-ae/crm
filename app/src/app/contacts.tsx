import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { ContactCard } from '../components/contacts/contact-card.tsx';
import { contentColumn } from '../components/layout/column.ts';
import { GridRow } from '../components/layout/grid-row.tsx';
import { ProjectBody } from '../components/layout/project-body.tsx';
import { ProjectTitle } from '../components/layout/project-title.tsx';
import { Screen } from '../components/layout/screen.tsx';
import { EmptyState } from '../components/states/empty-state.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { OfflineBanner } from '../components/states/offline-banner.tsx';
import { Button } from '../components/ui/button.tsx';
import { FilterButton } from '../components/ui/filter-button.tsx';
import { SearchField } from '../components/ui/search-field.tsx';
import { Text } from '../components/ui/text.tsx';
import type { ContactRow } from '../contracts/contacts.ts';
import { contactWords, oneCardEach, SORT_DIR } from '../lib/contacts/view.ts';
import {
  contactStore,
  NO_CONTACT_FILTERS,
  useContactFilters,
  useContactVersion,
} from '../lib/data/contact-store.ts';
import { useLeadVersion } from '../lib/data/lead-store.ts';
import { usePagedList } from '../lib/data/use-paged-list.ts';
import { t } from '../lib/i18n/index.ts';
import { cardColumns, chunk } from '../lib/layout/size-class.ts';
import { useSizeClass } from '../lib/layout/use-size-class.ts';
import { boxAfterQuery } from '../lib/leads/search-box.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { useSession } from '../lib/session/session-context.tsx';
import { layout, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

// Contacts (M15 S2): the people and companies of the chosen client project, staff only. Search, a filter and sort sheet,
// 20 at a time as the person scrolls; the paged list drops a contact that is already shown and an answer that is late.
function ContactsList({ projectId }: { projectId: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { api } = useSession();
  const filters = useContactFilters();
  const [search, setSearch] = useState(filters.q);
  const { sizeClass } = useSizeClass();
  const columns = cardColumns(sizeClass);

  // The box types freely; the list follows 400 ms after the last key.
  useEffect(() => {
    const id = setTimeout(() => {
      const q = contactWords(search);
      if (q !== filters.q) contactStore.setFilters({ q });
    }, 400);
    return () => clearTimeout(id);
  }, [search, filters.q]);
  // Emptied from outside (another client project, Clear): the box follows, or it would search for the old words again.
  useEffect(() => setSearch((typed) => boxAfterQuery(typed, filters.q)), [filters.q]);

  const key = [projectId, filters.q, filters.status, filters.sort].join('|');
  const list = usePagedList<ContactRow, null>(key, async (page) => {
    const res = await api.contacts({
      projectId,
      q: filters.q || undefined,
      status: filters.status ?? undefined,
      sort: filters.sort,
      dir: SORT_DIR[filters.sort],
      page,
    });
    return { rows: res.rows, total: res.total, extra: null };
  });
  const { state } = list;
  // Only a number that belongs to the filters on screen, never the 0 of a list that is still loading.
  const total = state.status === 'loading' || state.status === 'error' ? null : state.total;
  useEffect(() => contactStore.setTotal(total), [total]);

  // Back after a delete, or from a lead whose status changed: ask again. Otherwise the list stays where it was.
  const version = `${useContactVersion()}|${useLeadVersion()}`;
  const seen = useRef(version);
  useFocusEffect(
    useCallback(() => {
      if (seen.current !== version) {
        seen.current = version;
        void list.refresh();
      }
    }, [version, list.refresh]),
  );

  const open = useCallback(
    (row: ContactRow) =>
      router.push({ pathname: '/contact/[id]', params: { id: row.id, projectId } }),
    [router, projectId],
  );
  const contacts = useMemo(() => oneCardEach(state.rows), [state.rows]);
  const rows = useMemo(() => chunk(contacts, columns), [contacts, columns]);
  const filterCount = (filters.status ? 1 : 0) + (filters.sort !== NO_CONTACT_FILTERS.sort ? 1 : 0);

  let empty: React.ReactNode = null;
  if (state.status === 'loading') empty = <LoadingState rows={5} />;
  else if (state.status === 'error')
    empty = <ErrorState error={state.error} onRetry={list.retry} />;
  else if (state.rows.length === 0 && (filters.q || filters.status)) {
    empty = (
      <EmptyState
        icon="search"
        title={t('contacts.empty.matchTitle')}
        body={t('contacts.empty.matchBody')}
        actionLabel={t('contacts.empty.clear')}
        onAction={() => {
          setSearch('');
          contactStore.setFilters({ q: '', status: null });
        }}
      />
    );
  } else if (state.rows.length === 0) {
    empty = (
      <EmptyState
        icon="contact"
        title={t('contacts.empty.noneTitle')}
        body={t('contacts.empty.noneBody')}
      />
    );
  }

  return (
    <Screen
      edges={['bottom']}
      scroll={false}
      padded={false}
      header={
        <View style={styles.search}>
          <SearchField value={search} onChangeText={setSearch} placeholder={t('contacts.search')} />
          <FilterButton
            label={t('contacts.filter.title')}
            count={filterCount}
            onPress={() => router.push('/contact-filter')}
          />
        </View>
      }
    >
      <FlatList
        data={rows}
        keyExtractor={(row) => row[0]?.id ?? 'empty'}
        renderItem={({ item }) => (
          <GridRow
            items={item}
            columns={columns}
            render={(row) => <ContactCard row={row} onPress={open} />}
          />
        )}
        ItemSeparatorComponent={Gap}
        ListEmptyComponent={empty ?? undefined}
        ListFooterComponent={
          state.rows.length > 0 ? (
            <View style={styles.footer}>
              {state.more === 'loading' ? <LoadingState rows={1} /> : null}
              {state.more === 'error' ? (
                <>
                  <Text tone="muted" style={styles.center}>
                    {t('contacts.loadMoreFailed')}
                  </Text>
                  <Button label={t('common.retry')} onPress={list.retry} />
                </>
              ) : null}
              <Text variant="label" tone="muted" style={styles.center}>
                {t('contacts.count', { shown: contacts.length, total: state.total })}
              </Text>
            </View>
          ) : undefined
        }
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={state.status === 'refreshing'}
            onRefresh={list.refresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.raised}
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews
        initialNumToRender={8}
        windowSize={9}
        contentContainerStyle={[styles.content, contentColumn]}
      />
    </Screen>
  );
}

const Gap = () => <View style={{ height: layout.list }} />;

export default function Contacts() {
  return (
    <RequireRoute path="/contacts">
      <Stack.Screen options={{ headerTitle: () => <ProjectTitle title={t('contacts.title')} /> }} />
      <OfflineBanner />
      <ProjectBody>
        {({ projectId }) => <ContactsList key={projectId} projectId={projectId} />}
      </ProjectBody>
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
    paddingTop: space[2],
  },
  content: { paddingHorizontal: space[4], paddingBottom: space[8] },
  footer: { gap: space[3], paddingVertical: space[4] },
  center: { textAlign: 'center' },
});
