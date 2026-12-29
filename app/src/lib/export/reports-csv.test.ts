import { describe, expect, it } from 'vitest';
import { buildDimensions } from '../reports/dimension-rows.ts';
import { breakdown, clientBreakdown } from '../reports/fixture.ts';
import { type ReportsCsvLabels, reportsCsv } from './reports-csv.ts';

const text = {
  source: (s: string) => (s === 'meta' ? 'Meta' : s === 'google' ? 'Google' : s),
  status: (s: string) => s,
  noCampaign: '(no campaign)',
  unnamedCampaign: (tail: string) => `Campaign ending in ${tail}`,
  unassigned: 'Unassigned',
};
// The web's words (web/messages/en/reports.json, breakdown.*), as the Reports file prints them.
const labels: ReportsCsvLabels = {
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

describe('the Reports file', () => {
  it('has the web header and follows the visible tables, with names and no raw id', () => {
    const csv = reportsCsv(buildDimensions(breakdown(), text), 10, labels);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe(
      'Breakdown,Name,Leads,Share,New,MQL,SQL,Not qualified,MQL rate,SQL rate,Median first reply,Change',
    );
    expect(csv).toContain('Campaign,Campaign ending in 4821');
    expect(csv).not.toContain('1234564821');
    expect(csv).toContain('Source,Meta,6,60.0%');
  });

  it('has no Owner rows for a client user', () => {
    const csv = reportsCsv(buildDimensions(clientBreakdown(), text), 10, labels);
    expect(csv).not.toContain('Owner,');
  });

  it('writes the change in words, so no cell starts with a sign, and nothing for no previous period', () => {
    const csv = reportsCsv(buildDimensions(breakdown(), text).slice(0, 1), 10, labels);
    expect(csv).toContain('Up 50.0%'); // meta: 6 against 4
    expect(csv).not.toMatch(/,'?[+-]\d/);
    const google = csv.split('\r\n').find((l) => l.startsWith('Source,Google'));
    expect(google?.endsWith(',')).toBe(true); // previous period had no leads: empty, never Infinity
    expect(csv).not.toContain('Infinity');
  });
});
