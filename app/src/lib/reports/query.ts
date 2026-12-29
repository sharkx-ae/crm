import { NO_CAMPAIGN } from '../../contracts/reports.ts';

// What the person chose on the Reports screen: the range and the three filters (platform, status, campaign). It is sent
// to the api as the web sends it (`range`, or `from` and `to` together, then `source`, `status`, `campaign`).
export const RANGE_PRESETS = [7, 15, 30, 90] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export type RangeChoice =
  | { kind: 'preset'; days: RangePreset }
  | { kind: 'custom'; from: string; to: string };

export type ReportsChoice = {
  range: RangeChoice;
  source: string | null;
  status: string | null;
  /** The stored campaign text, or NO_CAMPAIGN for "(no campaign)". */
  campaign: string | null;
};

export const DEFAULT_CHOICE: ReportsChoice = {
  range: { kind: 'preset', days: 30 },
  source: null,
  status: null,
  campaign: null,
};

/** Filters set besides the range (what the Filters button counts). */
export const filterCount = (c: ReportsChoice): number =>
  (c.source ? 1 : 0) + (c.status ? 1 : 0) + (c.campaign ? 1 : 0);

export type ReportsApiQuery = {
  range?: number;
  from?: string;
  to?: string;
  source?: string;
  status?: string;
  campaign?: string;
};

/** The query the api reads: the range as `range` or as both dates, then only the filters that are set. */
export function toApiQuery(c: ReportsChoice): ReportsApiQuery {
  return {
    ...(c.range.kind === 'preset'
      ? { range: c.range.days }
      : { from: c.range.from, to: c.range.to }),
    ...(c.source ? { source: c.source } : {}),
    ...(c.status ? { status: c.status } : {}),
    ...(c.campaign ? { campaign: c.campaign } : {}),
  };
}

export const isNoCampaign = (campaign: string | null): boolean => campaign === NO_CAMPAIGN;

// ---- custom dates

export type DateProblem = 'format' | 'missing' | 'order' | 'long';

const DAY_MS = 864e5;
/** The api accepts at most 365 days between the two dates, which is 366 days counting both ends. */
export const MAX_SPAN_DAYS = 365;

/** A real calendar day written `YYYY-MM-DD`, as milliseconds at midnight UTC, or null. */
export function parseDay(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
    ? ms
    : null;
}

/** Why two typed dates cannot be asked for, or null when they can. Both are needed; the end is not before the start. */
export function dateProblem(from: string, to: string): DateProblem | null {
  if (!from.trim() || !to.trim()) return 'missing';
  const a = parseDay(from);
  const b = parseDay(to);
  if (a === null || b === null) return 'format';
  if (a > b) return 'order';
  if (b - a > MAX_SPAN_DAYS * DAY_MS) return 'long';
  return null;
}

/**
 * Dates as the person types them: a day, month and year may come with dots, slashes or spaces. Only the ISO form passes
 * through the contract, so everything is turned into it here, or left as it was when it cannot be read.
 */
export const cleanDay = (text: string): string => text.trim().replace(/[./\s]+/g, '-');
