import { describe, expect, it } from 'vitest';
import { reportsBreakdown } from '../../contracts/reports.ts';
import { campaignLabel, campaignTail, isCampaignId } from './campaign.ts';
import {
  dayPoints,
  funnelParts,
  hoursSummary,
  peakIndex,
  perDaySummary,
  weekdaySummary,
} from './charts.ts';
import { buildDimensions } from './dimension-rows.ts';
import {
  chooseSort,
  DIM_SORT_KEYS,
  type DimRow,
  NO_SORT,
  periodChange,
  sortDimRows,
} from './dimensions.ts';
import { breakdown, clientBreakdown } from './fixture.ts';
import { foldSources } from './fold-sources.ts';
import { changeSpoken, changeText, count, minutes, rate } from './numbers.ts';
import {
  cleanDay,
  DEFAULT_CHOICE,
  dateProblem,
  filterCount,
  parseDay,
  toApiQuery,
} from './query.ts';
import { reportTiles } from './tiles.ts';

const text = {
  source: (s: string) => `src:${s}`,
  status: (s: string) => `st:${s}`,
  noCampaign: '(no campaign)',
  unnamedCampaign: (tail: string) => `Campaign ending in ${tail}`,
  unassigned: 'Unassigned',
};

describe('the fixture is a real breakdown', () => {
  it('both shapes pass the contract the api answers with', () => {
    expect(reportsBreakdown.safeParse(breakdown()).success).toBe(true);
    expect(reportsBreakdown.safeParse(clientBreakdown()).success).toBe(true);
  });
});

describe('campaign names', () => {
  it('shows a name as it is, an id as its last four, and no campaign as the none text', () => {
    const labels = { none: '(no campaign)', unnamed: (t: string) => `Campaign ending in ${t}` };
    expect(campaignLabel('Two-bedroom launch', labels)).toBe('Two-bedroom launch');
    expect(campaignLabel('1234564821', labels)).toBe('Campaign ending in 4821');
    expect(campaignLabel(null, labels)).toBe('(no campaign)');
    expect(campaignLabel('  ', labels)).toBe('(no campaign)');
    expect(isCampaignId('4821')).toBe(true);
    expect(isCampaignId('Spring 2026')).toBe(false);
    expect(campaignTail('99')).toBe('99');
  });
});

describe('period change', () => {
  it('has no ratio for a zero previous value, never infinity', () => {
    expect(periodChange(5, 0)).toEqual({ kind: 'none' });
    expect(periodChange(0, 0)).toEqual({ kind: 'none' });
    expect(periodChange(Number.NaN, 3)).toEqual({ kind: 'none' });
  });
  it('reads up, down and same', () => {
    expect(periodChange(12, 10)).toEqual({ kind: 'up', ratio: 0.2 });
    expect(periodChange(5, 10)).toEqual({ kind: 'down', ratio: 0.5 });
    expect(periodChange(10, 10)).toEqual({ kind: 'same' });
  });
  it('says it in words, with a sign and the direction for a screen reader', () => {
    expect(changeText(periodChange(12, 10), 30)).toBe('+20.0% vs previous 30 days');
    expect(changeText(periodChange(5, 10), 7)).toBe('\u221250.0% vs previous 7 days');
    expect(changeText(periodChange(12, 10), 1)).toBe('+20.0% vs previous day');
    expect(changeText(periodChange(10, 10), 30)).toBe('Same as previous 30 days');
    expect(changeText(periodChange(10, 10), 1)).toBe('Same as previous day');
    expect(changeText(periodChange(1, 0), 30)).toBe('No previous period');
    expect(changeSpoken(periodChange(12, 10), 30)).toBe('Up. +20.0% vs previous 30 days');
    expect(changeSpoken(periodChange(5, 10), 30)).toContain('Down.');
  });
});

describe('figures read as on the web', () => {
  it('prints counts with grouping, rates with one decimal and a dash for no value', () => {
    expect(count(1234)).toBe('1,234');
    expect(rate(0.25)).toBe('25.0%');
    expect(rate(0.1234)).toBe('12.3%');
    expect(rate(null)).toBe('\u2014');
    expect(rate(Number.NaN)).toBe('\u2014');
  });
  it('prints reply times as the web does', () => {
    expect(minutes(null)).toBe('\u2014');
    expect(minutes(0.4)).toBe('<1 min');
    expect(minutes(7)).toBe('7 min');
    expect(minutes(59.6)).toBe('1 h');
    expect(minutes(60)).toBe('1 h');
    expect(minutes(65)).toBe('1 h 5 min');
    expect(minutes(100)).toBe('1 h 40 min');
    expect(minutes(-1)).toBe('\u2014');
  });
});

describe('the six totals', () => {
  it('are at most six, in the web order, each with its change', () => {
    const tiles = reportTiles(breakdown());
    expect(tiles.map((x) => x.key)).toEqual([
      'leads',
      'mql',
      'sql',
      'notQualified',
      'mqlRate',
      'sqlRate',
    ]);
    expect(tiles.map((x) => x.value)).toEqual(['10', '3', '2', '1', '30.0%', '20.0%']);
    expect(tiles[0]?.caption).toBe('+25.0% vs previous 3 days'); // 10 against 8, over the 3 days of the fixture
    expect(tiles[1]?.caption).toBe('\u221225.0% vs previous 3 days'); // 3 against 4
  });
  it('compare a rate with the rate of the period before, and say so when there was none', () => {
    const tiles = reportTiles(breakdown());
    // mql rate before: 4 / 8 = 0.5; now 0.3 -> down 40%
    expect(tiles[4]?.caption).toBe('\u221240.0% vs previous 3 days');
    const none = reportTiles(
      breakdown({
        previous: { leads: 0, mql: 0, sql: 0, notQualified: 0 },
        totals: { leads: 0, new: 0, mql: 0, sql: 0, notQualified: 0, mqlRate: null, sqlRate: null },
      }),
    );
    expect(none[4]?.value).toBe('\u2014');
    expect(none[4]?.caption).toBe('No previous period');
  });
});

describe('breakdown rows', () => {
  it('builds source, campaign, owner and status for staff, and no owner for a client user', () => {
    expect(buildDimensions(breakdown(), text).map((d) => d.key)).toEqual([
      'source',
      'campaign',
      'owner',
      'status',
    ]);
    expect(buildDimensions(clientBreakdown(), text).map((d) => d.key)).toEqual([
      'source',
      'campaign',
      'status',
    ]);
  });
  it('names campaigns by name, by the last four of an id, or as none, and links only what Leads can filter', () => {
    const campaign = buildDimensions(breakdown(), text).find((d) => d.key === 'campaign');
    expect(campaign?.rows.map((r) => r.label)).toEqual([
      'Two-bedroom launch',
      'Campaign ending in 4821',
      '(no campaign)',
    ]);
    expect(campaign?.rows.map((r) => r.open?.kind)).toEqual(['campaign', 'campaign', undefined]);
    expect(campaign?.rows[1]?.open?.value).toBe('1234564821');
  });
  it('opens leads for a source, a status and an owner (the unassigned bucket included)', () => {
    const dims = buildDimensions(breakdown(), text);
    expect(dims.find((d) => d.key === 'source')?.rows[0]?.open).toEqual({
      kind: 'source',
      value: 'meta',
    });
    expect(dims.find((d) => d.key === 'status')?.rows[1]?.open).toEqual({
      kind: 'status',
      value: 'mql',
    });
    const owner = dims.find((d) => d.key === 'owner');
    expect(owner?.rows.map((r) => r.label)).toEqual(['Layla Haddad', 'Unassigned']);
    expect(owner?.rows[1]?.open).toEqual({ kind: 'owner', value: 'unassigned' });
  });
});

describe('sorting the cards', () => {
  const rows = (): DimRow[] =>
    buildDimensions(breakdown(), text).find((d) => d.key === 'campaign')?.rows ?? [];
  it('keeps the api order with no sort, and never changes the input', () => {
    const input = rows();
    const out = sortDimRows(input, NO_SORT);
    expect(out.map((r) => r.leads)).toEqual([5, 3, 2]);
    expect(out).not.toBe(input);
  });
  it('sorts by a count both ways, and by name A to Z', () => {
    expect(sortDimRows(rows(), { sort: 'leads', dir: 'asc' }).map((r) => r.leads)).toEqual([
      2, 3, 5,
    ]);
    expect(sortDimRows(rows(), { sort: 'name', dir: 'asc' }).map((r) => r.label)).toEqual([
      '(no campaign)',
      'Campaign ending in 4821',
      'Two-bedroom launch',
    ]);
  });
  it('puts a missing value last in both directions', () => {
    const asc = sortDimRows(rows(), { sort: 'medianReply', dir: 'asc' });
    const desc = sortDimRows(rows(), { sort: 'medianReply', dir: 'desc' });
    expect(asc.map((r) => r.medianReplyMin)).toEqual([6, 12, null]);
    expect(desc.map((r) => r.medianReplyMin)).toEqual([12, 6, null]);
  });
  it('sorts by the change against the period before, "no previous" last', () => {
    const out = sortDimRows(rows(), { sort: 'change', dir: 'desc' });
    // 5 vs 5 same (0), 3 vs 4 down (-0.25), 2 vs 1 up (+1)
    expect(out.map((r) => r.leads)).toEqual([2, 5, 3]);
  });
  it('a tap chooses a choice with its natural direction, and a second tap flips it', () => {
    expect(chooseSort(NO_SORT, 'mqlRate')).toEqual({ sort: 'mqlRate', dir: 'desc' });
    expect(chooseSort(NO_SORT, 'name')).toEqual({ sort: 'name', dir: 'asc' });
    expect(chooseSort({ sort: 'name', dir: 'asc' }, 'name')).toEqual({ sort: 'name', dir: 'desc' });
    // no sort shows Leads, high to low: choosing Leads flips it to low to high
    expect(chooseSort(NO_SORT, 'leads')).toEqual({ sort: 'leads', dir: 'asc' });
    expect(DIM_SORT_KEYS).not.toContain('share');
  });
});

describe('leads by platform', () => {
  it('keeps up to five rows as they are, and folds the rest into one "other" row that still adds up', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((source, i) => ({ source, count: 10 - i }));
    expect(foldSources(six.slice(0, 5))).toHaveLength(5);
    const out = foldSources(six);
    expect(out).toHaveLength(5);
    expect(out[4]).toEqual({ kind: 'other', sources: 2, count: 6 + 5 });
    expect(out.reduce((n, r) => n + r.count, 0)).toBe(six.reduce((n, r) => n + r.count, 0));
  });
});

describe('what the person chose', () => {
  it('asks the api with the range, or both dates, then only the filters that are set', () => {
    expect(toApiQuery(DEFAULT_CHOICE)).toEqual({ range: 30 });
    expect(
      toApiQuery({
        range: { kind: 'custom', from: '2026-10-01', to: '2026-12-26' },
        source: 'meta',
        status: null,
        campaign: '__none__',
      }),
    ).toEqual({ from: '2026-10-01', to: '2026-12-26', source: 'meta', campaign: '__none__' });
  });
  it('counts the filters, not the range', () => {
    expect(filterCount(DEFAULT_CHOICE)).toBe(0);
    expect(filterCount({ ...DEFAULT_CHOICE, source: 'meta', campaign: 'x' })).toBe(2);
  });
  it('reads only real calendar days', () => {
    expect(parseDay('2026-02-28')).not.toBeNull();
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('26-02-01')).toBeNull();
    expect(parseDay('2026-1-1')).toBeNull();
    expect(cleanDay(' 2026/10/01 ')).toBe('2026-10-01');
    expect(cleanDay('2026.10.01')).toBe('2026-10-01');
  });
  it('refuses both dates missing, unreadable, reversed or over 366 days, as the api does', () => {
    expect(dateProblem('', '2026-12-01')).toBe('missing');
    expect(dateProblem('2026-12-01', '')).toBe('missing');
    expect(dateProblem('1 Oct', '2026-12-01')).toBe('format');
    expect(dateProblem('2026-12-02', '2026-12-01')).toBe('order');
    expect(dateProblem('2025-12-25', '2026-12-26')).toBe('long'); // 366 days apart is one over what the api takes
    expect(dateProblem('2025-12-26', '2026-12-26')).toBeNull(); // 365 apart = 366 days counting both ends
    expect(dateProblem('2025-12-26', '2026-12-25')).toBeNull();
    expect(dateProblem('2026-12-01', '2026-12-01')).toBeNull();
  });
});

describe('what the charts say', () => {
  it('draws the period before only when it had leads', () => {
    expect(dayPoints(breakdown()).map((p) => p.previous)).toEqual([1, 2, 5]);
    const empty = breakdown({ previous: { leads: 0, mql: 0, sql: 0, notQualified: 0 } });
    expect(dayPoints(empty).map((p) => p.previous)).toEqual([null, null, null]);
  });
  it('finds the first largest value above zero', () => {
    expect(peakIndex([0, 0, 0])).toBeNull();
    expect(peakIndex([1, 4, 4, 2])).toBe(1);
  });
  it('writes a sentence for each chart, for a screen reader', () => {
    expect(perDaySummary(dayPoints(breakdown()))).toBe(
      '10 leads in this period, about 3 a day. Best day: 24 Nov, 5 leads.',
    );
    expect(hoursSummary(breakdown().byHour)).toBe('Busiest hour: 09:00, 6 leads.');
    expect(weekdaySummary(breakdown().byWeekday)).toBe('Busiest weekday: Tue, 5 leads.');
    expect(hoursSummary(Array(24).fill(0))).toBe('No leads arrived in this period.');
  });
  it('splits the funnel into the four statuses with their shares', () => {
    const parts = funnelParts(breakdown().totals);
    expect(parts.map((p) => p.key)).toEqual(['new', 'mql', 'sql', 'not_qualified']);
    expect(parts.map((p) => p.share)).toEqual([40, 30, 20, 10]);
    expect(funnelParts({ ...breakdown().totals, leads: 0 }).every((p) => p.share === 0)).toBe(true);
  });
});
