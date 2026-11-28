import { getTranslations } from 'next-intl/server';
import type { HealthState } from '../../contracts/common.ts';
import type { ConnectionRow } from '../../contracts/hub.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Table, Td, Th } from '../ui/table.tsx';

const HEALTH: Record<HealthState, ChipTone> = {
  connected: 'ok',
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};

export async function ConnectionsTable({
  rows,
  showingAll,
}: {
  rows: ConnectionRow[];
  showingAll: boolean;
}) {
  const t = await getTranslations('integrations');
  if (rows.length === 0) {
    return (
      <EmptyState
        title={t('connections.empty')}
        body={showingAll ? undefined : t('connections.emptyBody')}
      />
    );
  }
  return (
    <Table aria-label={t('connections.table')}>
      <thead>
        <tr>
          <Th>{t('connections.client')}</Th>
          <Th>{t('connections.connector')}</Th>
          <Th>{t('connections.health')}</Th>
          <Th>{t('connections.badge')}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.projectId}-${row.platform}`}>
            <Td>
              <Link
                href={`/p/${row.projectId}/integrations`}
                className="font-heading text-sx-black"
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
  );
}
