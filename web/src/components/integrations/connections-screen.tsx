'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { HealthState } from '../../contracts/common.ts';
import type { ConnectionRow } from '../../contracts/hub.ts';
import { Link, usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { useLocalTable } from '../../lib/use-local-table.ts';
import { Card, CardToolbar } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Pagination } from '../ui/pagination.tsx';
import { Select } from '../ui/select.tsx';
import { SortTh, Table, Td } from '../ui/table.tsx';
import { Tabs, TabsList, TabsPanel, TabsTrigger } from '../ui/tabs.tsx';

const HEALTH: Record<HealthState, ChipTone> = {
  connected: 'ok',
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};
const HEALTH_ORDER: HealthState[] = ['connected', 'needs_attention', 'broken', 'not_connected'];
const NEEDS: HealthState[] = ['broken', 'needs_attention'];

type SortKey = 'client' | 'connector' | 'status' | 'release';

// Connections across every client (agency view): the Needs attention and All connections tabs, three filters (client,
// connector, health status), column sorting and paging. `rows` is the whole list; the tab lives in the address
// (?attention=all), the filters and the page are held here.
export function ConnectionsScreen({
  rows,
  showingAll,
}: {
  rows: ConnectionRow[];
  showingAll: boolean;
}) {
  const t = useTranslations('integrations');
  const tUi = useTranslations('ui');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The filters live in the address (?client&connector&health), so they survive leaving the screen and coming back.
  const client = params.get('client') ?? '';
  const connector = params.get('connector') ?? '';
  const status = params.get('health') ?? '';
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname);
  };

  const needsCount = rows.filter((r) => NEEDS.includes(r.status)).length;
  const inTab = useMemo(
    () => (showingAll ? rows : rows.filter((r) => NEEDS.includes(r.status))),
    [rows, showingAll],
  );
  const clients = useMemo(
    () =>
      [...new Map(inTab.map((r) => [r.projectId, r.projectName])).entries()]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [inTab],
  );
  const connectors = useMemo(
    () =>
      [...new Set(inTab.map((r) => r.platform))].map((p) => ({
        value: p,
        label: t(`platform.${p}`),
      })),
    [inTab, t],
  );
  const visible = useMemo(
    () =>
      inTab.filter(
        (r) =>
          (!client || r.projectId === client) &&
          (!connector || r.platform === connector) &&
          (!status || r.status === status),
      ),
    [inTab, client, connector, status],
  );
  const sortValue = useMemo(
    () => (r: ConnectionRow, key: SortKey) =>
      key === 'client'
        ? r.projectName
        : key === 'connector'
          ? t(`platform.${r.platform}`)
          : key === 'status'
            ? HEALTH_ORDER.indexOf(r.status)
            : r.release,
    [t],
  );
  const table = useLocalTable(visible, sortValue);
  const filtered = Boolean(client || connector || status);
  const tab = showingAll ? 'all' : 'needs';

  const clear = () => {
    const next = new URLSearchParams(params.toString());
    for (const key of ['client', 'connector', 'health']) next.delete(key);
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname);
  };

  return (
    <Card flush fill>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params.toString());
          if (v === 'all') next.set('attention', 'all');
          else next.delete('attention');
          const q = next.toString();
          router.replace(q ? `${pathname}?${q}` : pathname);
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList label={t('connections.tabs')} className="px-4 rail:px-6">
          <TabsTrigger value="needs" count={needsCount}>
            {t('connections.needs')}
          </TabsTrigger>
          <TabsTrigger value="all" count={rows.length}>
            {t('connections.all')}
          </TabsTrigger>
        </TabsList>
        <CardToolbar>
          <Select
            size="sm"
            fit
            aria-label={t('connections.client')}
            value={client}
            onValueChange={(v) => setParam('client', v)}
            options={[{ value: '', label: t('connections.allClients') }, ...clients]}
          />
          <Select
            size="sm"
            fit
            aria-label={t('connections.connector')}
            value={connector}
            onValueChange={(v) => setParam('connector', v)}
            options={[{ value: '', label: t('connections.allConnectors') }, ...connectors]}
          />
          <Select
            size="sm"
            fit
            aria-label={t('connections.health')}
            value={status}
            onValueChange={(v) => setParam('health', v)}
            options={[
              { value: '', label: t('connections.allStatuses') },
              ...HEALTH_ORDER.map((s) => ({ value: s, label: t(`health.${s}`) })),
            ]}
          />
        </CardToolbar>
        <TabsPanel value={tab} className="flex min-h-0 flex-1 flex-col">
          {table.view.length === 0 ? (
            filtered ? (
              <EmptyState
                title={t('connections.noMatch')}
                action={
                  <button
                    type="button"
                    onClick={clear}
                    className="focus-ring font-label text-role-accent underline-offset-2 hover:underline"
                  >
                    {t('connections.clear')}
                  </button>
                }
              />
            ) : (
              <EmptyState
                title={t('connections.empty')}
                body={showingAll ? undefined : t('connections.emptyBody')}
              />
            )
          ) : (
            <Table aria-label={t('connections.table')}>
              <thead>
                <tr>
                  {(
                    [
                      ['client', t('connections.client')],
                      ['connector', t('connections.connector')],
                      ['status', t('connections.health')],
                      ['release', t('connections.badge')],
                    ] as const
                  ).map(([key, label]) => (
                    <SortTh
                      key={key}
                      sortKey={key}
                      active={table.sort.sort}
                      dir={table.sort.dir}
                      onSort={table.onSort}
                      label={tUi('sortBy', { column: label })}
                    >
                      {label}
                    </SortTh>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.view.map((row) => (
                  <tr key={`${row.projectId}-${row.platform}`}>
                    <Td>
                      <Link
                        href={`/p/${row.projectId}/integrations`}
                        className="font-heading text-role-ink"
                      >
                        {row.projectName}
                      </Link>
                    </Td>
                    <Td>{t(`platform.${row.platform}`)}</Td>
                    <Td>
                      <Chip tone={HEALTH[row.status]}>{t(`health.${row.status}`)}</Chip>
                    </Td>
                    <Td>
                      <Chip tone="tag">{t(`release.${row.release}`)}</Chip>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </TabsPanel>
      </Tabs>
      {table.total > 0 ? (
        <Pagination
          page={table.page}
          size={table.size}
          total={table.total}
          shown={table.view.length}
          onPageChange={table.onPageChange}
          onSizeChange={table.onSizeChange}
        />
      ) : null}
    </Card>
  );
}
