import type { LeadStatus } from '../../contracts/common.ts';
import type { LeadTab } from '../../contracts/leads.ts';
import type { OverviewResponse } from '../../contracts/reports.ts';

// R13: the panels under the overview tiles, as plain data. Counts only, no per-manager figures, no funnel.
type Panels = Pick<OverviewResponse, 'byStatus' | 'sourceQuality'>;

export const STAGES: LeadStatus[] = ['new', 'mql', 'sql', 'not_qualified'];

const FIELD = { new: 'new', mql: 'mql', sql: 'sql', not_qualified: 'notQualified' } as const;

/** The Leads tab that shows one status. */
export const TAB_OF_STATUS: Record<LeadStatus, LeadTab> = {
  new: 'unreviewed',
  mql: 'mql',
  sql: 'sql',
  not_qualified: 'not_qualified',
};

export type StageRow = { status: LeadStatus; count: number; share: number };

/** Stage snapshot: each stage's count and its whole-percent share of the total (0 when there are no leads). */
export function stageRows(by: Panels['byStatus']): { total: number; rows: StageRow[] } {
  const total = STAGES.reduce((sum, s) => sum + by[FIELD[s]], 0);
  const rows = STAGES.map((status) => {
    const count = by[FIELD[status]];
    return { status, count, share: total === 0 ? 0 : Math.round((count / total) * 100) };
  });
  return { total, rows };
}

export type SourceRow = {
  source: string;
  leads: number;
  mql: number;
  sql: number;
  sqlRate: number;
};

/** Leads by source, the busiest first (ties by name), with the share of its leads that reached SQL. */
export function sourceRows(quality: Panels['sourceQuality']): SourceRow[] {
  return quality
    .filter((q) => q.leads > 0)
    .map((q) => ({ ...q, sqlRate: Math.round((q.sql / q.leads) * 100) }))
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));
}

/** Staff only: the two counters of "Needs attention", or null for a client (and when both are zero, still shown). */
export function attention(
  data: OverviewResponse,
): { slowReplies: number; overdueTasks: number } | null {
  return data.view === 'staff' ? data.attention : null;
}
