import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { campaignLabel } from './campaign.ts';
import type { DimKey, DimRow } from './dimensions.ts';

// Turns the api's breakdown into the rows of the breakdown cards (R14). Ported from
// web/src/lib/reports/dimension-rows.ts. Which dimensions exist follows the api: `byOwner` is absent for a client user,
// so the Owner dimension is absent too.

export type RowText = {
  source: (source: string) => string;
  status: (status: string) => string;
  /** "(no campaign)" */
  noCampaign: string;
  /** "Campaign ending in 4821" */
  unnamedCampaign: (tail: string) => string;
  /** "Unassigned" */
  unassigned: string;
};

export type BuiltDimension = { key: DimKey; rows: DimRow[] };

const base = (r: Omit<DimRow, 'key' | 'label' | 'open'>) => ({
  leads: r.leads,
  new: r.new,
  mql: r.mql,
  sql: r.sql,
  notQualified: r.notQualified,
  mqlRate: r.mqlRate,
  sqlRate: r.sqlRate,
  medianReplyMin: r.medianReplyMin,
  previousLeads: r.previousLeads,
});

export function buildDimensions(data: ReportsBreakdown, text: RowText): BuiltDimension[] {
  const out: BuiltDimension[] = [
    {
      key: 'source',
      rows: data.bySource.map((r) => ({
        key: r.source,
        label: text.source(r.source),
        open: { kind: 'source' as const, value: r.source },
        ...base(r),
      })),
    },
    {
      key: 'campaign',
      rows: data.byCampaign.map((r) => ({
        key: r.campaign ?? '__none__',
        label: campaignLabel(r.campaign, { none: text.noCampaign, unnamed: text.unnamedCampaign }),
        // A campaign opens the Leads search for what the lead stored; "no campaign" has nothing to search for.
        open: r.campaign ? { kind: 'campaign' as const, value: r.campaign } : undefined,
        ...base(r),
      })),
    },
  ];
  // Owner is per-manager data: the api sends it to staff only.
  if (data.byOwner) {
    out.push({
      key: 'owner',
      rows: data.byOwner.map((r) => ({
        key: r.ownerId ?? '__none__',
        label: r.ownerName ?? text.unassigned,
        open: { kind: 'owner' as const, value: r.ownerId ?? 'unassigned' },
        ...base(r),
      })),
    });
  }
  out.push({
    key: 'status',
    rows: data.byStatus.map((r) => ({
      key: r.status,
      label: text.status(r.status),
      open: { kind: 'status' as const, value: r.status },
      ...base(r),
    })),
  });
  return out;
}
