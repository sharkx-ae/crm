import { describe, expect, it } from 'vitest';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { campaignTail, campaignText, isCampaignId } from './campaign.ts';
import { reportsCsv } from './csv.ts';
import { buildDimensions } from './dimension-rows.ts';
import { changeValue, type DimRow, periodChange, sortDimRows } from './dimensions.ts';

const text = {
  none: '(no campaign)',
  unnamed: (tail: string) => `Campaign ending in ${tail}`,
  idTitle: (id: string) => `Campaign ID: ${id}`,
};

describe('campaign names (R14)', () => {
  it('shows a name as it is', () => {
    expect(campaignText('Spring offer', text)).toEqual({ label: 'Spring offer' });
  });

  it('turns a digits-only value into "Campaign ending in 4821" with the full id in the tooltip', () => {
    const got = campaignText('23915047812', text);
    expect(got.label).toBe('Campaign ending in 7812');
    expect(got.title).toBe('Campaign ID: 23915047812');
    expect(got.label).not.toContain('23915047812');
  });

  it('a short id still gives a readable label, and a blank is "no campaign"', () => {
    expect(campaignText('42', text).label).toBe('Campaign ending in 42');
    expect(campaignText('  ', text).label).toBe('(no campaign)');
    expect(campaignText(null, text).label).toBe('(no campaign)');
  });

  it('only digits make an id; a name with digits is a name', () => {
    expect(isCampaignId('12345')).toBe(true);
    expect(isCampaignId('JVC 1BR 2026')).toBe(false);
    expect(isCampaignId('2026 Launch')).toBe(false);
    expect(campaignTail('9876543210')).toBe('3210');
  });
});

describe('change against the period before (R14)', () => {
  it('a zero previous period is "none", never infinity or NaN', () => {
    expect(periodChange(5, 0)).toEqual({ kind: 'none' });
    expect(periodChange(0, 0)).toEqual({ kind: 'none' });
    expect(changeValue(periodChange(5, 0))).toBeNull();
  });

  it('up, down and the same', () => {
    expect(periodChange(15, 10)).toEqual({ kind: 'up', ratio: 0.5 });
    expect(periodChange(5, 10)).toEqual({ kind: 'down', ratio: 0.5 });
    expect(periodChange(10, 10)).toEqual({ kind: 'same' });
    expect(changeValue(periodChange(5, 10))).toBe(-0.5);
  });

  it('never returns a non-finite ratio', () => {
    expect(periodChange(Number.NaN, 3)).toEqual({ kind: 'none' });
    expect(periodChange(3, Number.POSITIVE_INFINITY)).not.toHaveProperty('ratio', Infinity);
  });
});

const row = (key: string, leads: number, extra: Partial<DimRow> = {}): DimRow => ({
  key,
  label: key,
  leads,
  new: 0,
  mql: 0,
  sql: 0,
  notQualified: 0,
  mqlRate: 0,
  sqlRate: 0,
  medianReplyMin: null,
  previousLeads: 0,
  ...extra,
});

describe('sorting the dimension table', () => {
  const rows = [
    row('b', 5, { medianReplyMin: 30, previousLeads: 10 }),
    row('a', 9, { medianReplyMin: 5, previousLeads: 3 }),
    row('c', 1, { previousLeads: 0 }),
  ];

  it('no sort keeps the api order', () => {
    expect(sortDimRows(rows, { sort: '', dir: 'asc' }, 15, 'en').map((r) => r.key)).toEqual([
      'b',
      'a',
      'c',
    ]);
  });

  it('sorts numbers both ways and names by locale', () => {
    expect(sortDimRows(rows, { sort: 'leads', dir: 'desc' }, 15, 'en').map((r) => r.key)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(sortDimRows(rows, { sort: 'name', dir: 'asc' }, 15, 'en').map((r) => r.key)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('rows with no value (no reply, no previous period) go last in both directions', () => {
    for (const dir of ['asc', 'desc'] as const) {
      expect(sortDimRows(rows, { sort: 'medianReply', dir }, 15, 'en').at(-1)?.key).toBe('c');
      expect(sortDimRows(rows, { sort: 'change', dir }, 15, 'en').at(-1)?.key).toBe('c');
    }
  });
});

const quality = (leads: number) => ({
  leads,
  new: leads,
  mql: 0,
  sql: 0,
  notQualified: 0,
  mqlRate: 0,
  sqlRate: 0,
  medianReplyMin: null,
  previousLeads: 0,
});
const breakdown = {
  bySource: [{ source: 'google', ...quality(3) }],
  byCampaign: [
    { campaign: '23915047812', campaignName: null, campaignId: '23915047812', ...quality(2) },
    { campaign: null, campaignName: null, campaignId: null, ...quality(1) },
  ],
  byStatus: [{ status: 'new', ...quality(3) }],
} as unknown as ReportsBreakdown;
const names = {
  source: (s: string) => s,
  status: (s: string) => s,
  noCampaign: '(no campaign)',
  unnamedCampaign: (tail: string) => `Campaign ending in ${tail}`,
  campaignIdTitle: (id: string) => `Campaign ID: ${id}`,
  unassigned: 'Unassigned',
};
const labels = {
  dimension: 'Breakdown',
  name: 'Name',
  leads: 'Leads',
  share: 'Share',
  new: 'New',
  mql: 'MQL',
  sql: 'SQL',
  notQualified: 'Not qualified',
  mqlRate: 'MQL rate',
  sqlRate: 'SQL rate',
  medianReply: 'Median first reply',
  change: 'Change',
  up: 'Up',
  down: 'Down',
  same: 'Same',
  dimensions: { source: 'Source', campaign: 'Campaign', owner: 'Owner', status: 'Status' },
};

describe('the dimensions of a role', () => {
  it('a client body has no Owner dimension; staff get it', () => {
    const client = buildDimensions(breakdown, 'p1', names);
    expect(client.map((d) => d.key)).toEqual(['source', 'campaign', 'status']);
    const staff = buildDimensions(
      {
        ...breakdown,
        byOwner: [{ ownerId: null, ownerName: null, ...quality(3) }],
      } as unknown as ReportsBreakdown,
      'p1',
      names,
    );
    expect(staff.map((d) => d.key)).toEqual(['source', 'campaign', 'owner', 'status']);
    expect(staff.find((d) => d.key === 'owner')?.rows[0]?.label).toBe('Unassigned');
  });

  it('the campaign rows never carry the raw id as a label', () => {
    const campaigns = buildDimensions(breakdown, 'p1', names).find((d) => d.key === 'campaign');
    expect(campaigns?.rows.map((r) => r.label)).toEqual([
      'Campaign ending in 7812',
      '(no campaign)',
    ]);
    expect(campaigns?.rows[0]?.title).toBe('Campaign ID: 23915047812');
  });
});

describe('the Reports CSV', () => {
  it('follows the visible tables, with names and no raw id', () => {
    const csv = reportsCsv(buildDimensions(breakdown, 'p1', names), 3, labels);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe(
      'Breakdown,Name,Leads,Share,New,MQL,SQL,Not qualified,MQL rate,SQL rate,Median first reply,Change',
    );
    expect(csv).toContain('Campaign,Campaign ending in 7812,2,66.7%');
    expect(csv).not.toContain('23915047812');
    expect(csv).not.toContain('Owner');
  });

  it('writes the change in words, so no cell starts with a sign', () => {
    const rows = buildDimensions(breakdown, 'p1', names).slice(0, 1);
    const first = rows[0]?.rows[0];
    if (first) first.previousLeads = 2;
    const csv = reportsCsv(rows, 3, labels);
    expect(csv).toContain('Up 50.0%');
    expect(csv).not.toMatch(/,'?[+-]\d/);
  });
});
