import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { campaignText } from './campaign.ts';
import type { DimKey, DimRow } from './dimensions.ts';

// Turns the api's breakdown into the rows of the dimension table (R14). The screen and the CSV use the same rows, so the
// file always matches the table. Which dimensions exist follows the api: `byOwner` is absent for a client, so the Owner
// dimension is absent too, on screen, in the PDF and in the CSV.

export type RowText = {
  source: (source: string) => string;
  status: (status: string) => string;
  /** "(no campaign)" */
  noCampaign: string;
  /** "Campaign ending in 4821" */
  unnamedCampaign: (tail: string) => string;
  /** "Campaign ID: …" (the tooltip) */
  campaignIdTitle: (id: string) => string;
  /** "Unassigned" */
  unassigned: string;
};

export type BuiltDimension = { key: DimKey; rows: DimRow[] };

const base = (r: Omit<DimRow, 'key' | 'label' | 'title' | 'href'>) => ({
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

export function buildDimensions(
  data: ReportsBreakdown,
  projectId: string,
  text: RowText,
): BuiltDimension[] {
  const out: BuiltDimension[] = [
    {
      key: 'source',
      rows: data.bySource.map((r) => ({
        key: r.source,
        label: text.source(r.source),
        href: `/p/${projectId}/leads?source=${r.source}`,
        ...base(r),
      })),
    },
    {
      key: 'campaign',
      rows: data.byCampaign.map((r) => {
        const name = campaignText(r.campaign, {
          none: text.noCampaign,
          unnamed: text.unnamedCampaign,
          idTitle: text.campaignIdTitle,
        });
        return {
          key: r.campaign ?? '__none__',
          label: name.label,
          title: name.title,
          // A campaign opens the Leads search for what the lead stored; "no campaign" has nothing to search for.
          href: r.campaign
            ? `/p/${projectId}/leads?q=${encodeURIComponent(r.campaign)}`
            : undefined,
          ...base(r),
        };
      }),
    },
  ];
  // Owner is per-manager data: the api sends it to staff only.
  if (data.byOwner) {
    out.push({
      key: 'owner',
      rows: data.byOwner.map((r) => ({
        key: r.ownerId ?? '__none__',
        label: r.ownerName ?? text.unassigned,
        ...base(r),
      })),
    });
  }
  out.push({
    key: 'status',
    rows: data.byStatus.map((r) => ({ key: r.status, label: text.status(r.status), ...base(r) })),
  });
  return out;
}
