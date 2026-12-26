'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { LeadStatus } from '../../contracts/common.ts';
import type { LeadSort, StaffLeadRow, WaitingLeadRow } from '../../contracts/leads.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { nextSort, type Sort } from '../../lib/sort.ts';
import { Phone, UserText } from '../ui/bidi.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { ClickRow } from '../ui/click-row.tsx';
import { SortTh, Table, Td, Th } from '../ui/table.tsx';
import { LeadActionsMenu } from './lead-actions-menu.tsx';
import { LeadSource } from './lead-source.tsx';
import { QuickName } from './quick-name.tsx';

export const STATUS_TONE: Record<LeadStatus, ChipTone> = {
  new: 'new',
  mql: 'mql',
  sql: 'sql',
  not_qualified: 'nq',
};

export type LeadTableRow = WaitingLeadRow | StaffLeadRow;

/** What the staff kebab of a row does (L7). The table only draws the menu; the screen owns the form and the dialog. */
export type RowActions = {
  onEdit: (row: StaffLeadRow) => void;
  onDelete: (row: StaffLeadRow) => void;
};

/** The status as the chip shows it: colour dot and the word, never colour alone. */
export function StatusChip({ status }: { status: LeadStatus }) {
  const t = useTranslations('common.status');
  return <Chip tone={STATUS_TONE[status]}>{t(status)}</Chip>;
}

/**
 * The rows (mockup `sx-table leads-t`). A new, unreviewed lead has the red edge. The first cell holds a real link to
 * the drawer; the whole row is a mouse shortcut to it. A client's table may add its inline "Mark
 * as" column (`renderMark`).
 */
export function LeadsTable({
  rows,
  showOwner,
  hrefFor,
  renderMark,
  showStatus = true,
  label,
  sort,
  onSort,
  rowActions,
}: {
  rows: readonly LeadTableRow[];
  /** The Owner column; the Overview's waiting list has none. */
  showOwner: boolean;
  hrefFor: (id: string) => string;
  renderMark?: (row: WaitingLeadRow) => ReactNode;
  /** The Overview's waiting list leaves it out: every row there is still new (mockup waitCard). */
  showStatus?: boolean;
  /** The table's accessible name; the Leads screen's by default. */
  label?: string;
  /** The sorted column, and what to do when a header is clicked. Without them the headers are plain text. */
  sort?: Sort<LeadSort>;
  onSort?: (next: Sort<LeadSort>) => void;
  /** Staff only: the kebab column (Edit and Delete) and the pencil beside each name. Without it there is neither. */
  rowActions?: RowActions;
}) {
  const t = useTranslations('leads');
  const format = useProjectFormat();
  const tUi = useTranslations('ui');

  // A sortable header when the screen passes the sort state, a plain one otherwise (the Overview's waiting list).
  const head = (key: LeadSort, text: string, num = false) =>
    sort && onSort ? (
      <SortTh
        sortKey={key}
        active={sort.sort}
        dir={sort.dir}
        onSort={(k) => onSort(nextSort(sort, k))}
        label={tUi('sortBy', { column: text })}
        num={num}
      >
        {text}
      </SortTh>
    ) : (
      <Th num={num}>{text}</Th>
    );

  return (
    <Table aria-label={label ?? t('table')}>
      <thead>
        <tr>
          {head('lead', t('columns.lead'))}
          {head('source', t('columns.source'))}
          {head('campaign', t('columns.campaign'))}
          {showStatus ? head('status', t('columns.status')) : null}
          {showOwner ? head('owner', t('columns.owner')) : null}
          {head('received', t('columns.received'), true)}
          {renderMark ? <Th>{t('columns.markAs')}</Th> : null}
          {rowActions ? (
            <Th className="w-px">
              <span className="sr-only">{t('columns.actions')}</span>
            </Th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const href = hrefFor(r.id);
          const name = r.name ?? r.phoneDisplay ?? t('unnamed');
          const link = (
            <Link
              href={href}
              aria-label={t('open', { name })}
              className="flex min-w-0 flex-col leading-snug text-role-ink no-underline"
            >
              <span title={name} className="block max-w-[32ch] truncate font-heading text-section">
                {r.name ? (
                  <UserText>{r.name}</UserText>
                ) : r.phoneDisplay ? (
                  <Phone>{r.phoneDisplay}</Phone>
                ) : (
                  name
                )}
              </span>
              {r.name && r.phoneDisplay ? (
                <Phone className="text-label text-role-ink-muted">{r.phoneDisplay}</Phone>
              ) : null}
            </Link>
          );
          return (
            <ClickRow key={r.id} href={href} fresh={r.status === 'new'}>
              <Td>
                {rowActions && 'ownerId' in r ? (
                  <QuickName lead={r} label={name}>
                    {link}
                  </QuickName>
                ) : (
                  link
                )}
              </Td>
              <Td>
                <LeadSource source={r.source} answers={r.answers} />
              </Td>
              <Td className="max-w-[28ch] truncate" title={r.campaign ?? undefined}>
                {r.campaign ? <UserText>{r.campaign}</UserText> : null}
              </Td>
              {showStatus ? (
                <Td>
                  <StatusChip status={r.status} />
                </Td>
              ) : null}
              {showOwner ? (
                <Td>
                  {'ownerName' in r && r.ownerName ? (
                    <UserText>{r.ownerName}</UserText>
                  ) : (
                    <span className="text-role-ink-muted">{t('toolbar.unassigned')}</span>
                  )}
                </Td>
              ) : null}
              <Td num>{format.ago(r.createdAt)}</Td>
              {renderMark ? <Td>{renderMark(r)}</Td> : null}
              {rowActions && 'ownerId' in r ? (
                // Events from the menu and its dialogs bubble through the React tree: keep them off the row's
                // "open the lead" click.
                <Td className="w-px py-1" onClick={(e) => e.stopPropagation()}>
                  <LeadActionsMenu
                    name={name}
                    onEdit={() => rowActions.onEdit(r)}
                    onDelete={() => rowActions.onDelete(r)}
                  />
                </Td>
              ) : null}
            </ClickRow>
          );
        })}
      </tbody>
    </Table>
  );
}
