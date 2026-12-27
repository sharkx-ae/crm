import type { ReportsBreakdown } from '../../contracts/reports.ts';

// A small breakdown for the tests: 3 days, a previous period, two campaigns (one only an id), staff and client shapes.
const quality = { new: 0, notQualified: 0, mqlRate: 0, sqlRate: 0 };
export const breakdown = (overrides: Partial<ReportsBreakdown> = {}): ReportsBreakdown => ({
  range: 30,
  custom: false,
  from: '2026-11-23',
  to: '2026-11-25',
  totals: { leads: 10, new: 4, mql: 3, sql: 2, notQualified: 1, mqlRate: 0.3, sqlRate: 0.2 },
  previous: { leads: 8, mql: 4, sql: 1, notQualified: 2 },
  previousPerDay: [1, 2, 5],
  perDay: [
    { date: '2026-11-23', count: 2 },
    { date: '2026-11-24', count: 5 },
    { date: '2026-11-25', count: 3 },
  ],
  byHour: [...Array(24).keys()].map((h) => (h === 9 ? 6 : h === 14 ? 4 : 0)),
  campaigns: ['Two-bedroom launch', '1234564821'],
  byWeekday: [1, 5, 0, 0, 4, 0, 0],
  response: {
    medianMin: 7,
    p90Min: 100,
    replied: 6,
    buckets: { fast: 3, quick: 2, slow: 1, late: 0 },
  },
  bySource: [
    { source: 'meta', ...quality, leads: 6, mql: 2, sql: 1, medianReplyMin: 5, previousLeads: 4 },
    {
      source: 'google',
      ...quality,
      leads: 4,
      mql: 1,
      sql: 1,
      medianReplyMin: null,
      previousLeads: 0,
    },
  ],
  byCampaign: [
    {
      campaign: 'Two-bedroom launch',
      campaignName: 'Two-bedroom launch',
      campaignId: null,
      ...quality,
      leads: 5,
      mql: 2,
      sql: 1,
      medianReplyMin: 6,
      previousLeads: 5,
    },
    {
      campaign: '1234564821',
      campaignName: null,
      campaignId: '1234564821',
      ...quality,
      leads: 3,
      mql: 1,
      sql: 0,
      medianReplyMin: null,
      previousLeads: 4,
    },
    {
      campaign: null,
      campaignName: null,
      campaignId: null,
      ...quality,
      leads: 2,
      mql: 0,
      sql: 1,
      medianReplyMin: 12,
      previousLeads: 1,
    },
  ],
  byStatus: [
    { status: 'new', ...quality, leads: 4, mql: 0, sql: 0, medianReplyMin: null, previousLeads: 3 },
    { status: 'mql', ...quality, leads: 3, mql: 3, sql: 0, medianReplyMin: 9, previousLeads: 4 },
  ],
  byOwner: [
    {
      ownerId: '00000000-0000-4000-8000-000000000009',
      ownerName: 'Layla Haddad',
      ...quality,
      leads: 7,
      mql: 3,
      sql: 2,
      medianReplyMin: 4,
      previousLeads: 6,
    },
    {
      ownerId: null,
      ownerName: null,
      ...quality,
      leads: 3,
      mql: 0,
      sql: 0,
      medianReplyMin: null,
      previousLeads: 2,
    },
  ],
  ...overrides,
});

/** The same answer as a client user gets it: no per-owner data. */
export const clientBreakdown = (): ReportsBreakdown => {
  const { byOwner: _owner, ...rest } = breakdown();
  return rest;
};
