import { describe, expect, it } from 'vitest';
import { auditQuery } from '../contracts/audit.ts';
import {
  AGENCY_ZONE,
  AUDIT_LIMIT,
  type AuditFilters,
  auditApiParams,
  auditSearch,
  auditZone,
  auditZoneInstant,
  parseAuditAddress,
} from './audit-url.ts';
import { zoneLabel } from './i18n/format.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const EMPTY: AuditFilters = {
  userId: '',
  action: '',
  projectId: '',
  from: '',
  to: '',
  cursor: '',
};
const at = (over: Partial<AuditFilters>): AuditFilters => ({ ...EMPTY, ...over });

// 20:30Z is 00:30 the next calendar day in Dubai (UTC+4) and still the same day in Casablanca,
// whether that zone is UTC+0 or UTC+1.
const ROW = new Date('2026-02-04T20:30:00.000Z');

const covers = (zone: string, day: string, instant: Date) => {
  const params = auditApiParams(at({ from: day, to: day }), zone);
  const from = new Date(params.get('from') ?? '');
  const to = new Date(params.get('to') ?? '');
  return instant >= from && instant <= to;
};

describe('parseAuditAddress', () => {
  it('reads every filter and defaults when the address is empty', () => {
    expect(parseAuditAddress({})).toEqual(EMPTY);
    expect(
      parseAuditAddress({
        userId: USER,
        action: 'lead.status_changed',
        projectId: CLIENT,
        from: '2026-02-04',
        to: '2026-02-05',
        cursor: 'opaque-cursor',
      }),
    ).toEqual(
      at({
        userId: USER,
        action: 'lead.status_changed',
        projectId: CLIENT,
        from: '2026-02-04',
        to: '2026-02-05',
        cursor: 'opaque-cursor',
      }),
    );
  });

  it('drops values the contract would refuse, and keeps the cursor opaque', () => {
    expect(
      parseAuditAddress({
        userId: 'nope',
        action: 'NOT VALID',
        projectId: 'also-nope',
        from: 'yesterday',
        to: '2026-02-31',
        cursor: 'x'.repeat(201),
      }),
    ).toEqual(EMPTY);
    const cursor = 'abc+/=still-opaque';
    expect(parseAuditAddress({ cursor }).cursor).toBe(cursor);
    expect(parseAuditAddress({ action: ['auth.login', 'auth.logout'] }).action).toBe('auth.login');
  });
});

describe('auditSearch', () => {
  it('leaves empty filters out', () => {
    expect(auditSearch(EMPTY)).toBe('');
    expect(auditSearch(at({ action: 'auth.login', from: '2026-02-05' }))).toBe(
      '?action=auth.login&from=2026-02-05',
    );
  });

  it('drops the cursor when a filter changes and keeps it when the page moves', () => {
    const paged = at({ userId: USER, projectId: CLIENT, cursor: 'page-one' });
    expect(auditSearch(paged, { action: 'lead.created' })).toBe(
      `?userId=${USER}&action=lead.created&projectId=${CLIENT}`,
    );
    expect(auditSearch(paged, { from: '2026-02-01' })).not.toContain('cursor');
    expect(auditSearch(paged, { cursor: 'page-two' })).toBe(
      `?userId=${USER}&projectId=${CLIENT}&cursor=page-two`,
    );
    expect(auditSearch(paged, { userId: USER })).toBe(
      `?userId=${USER}&projectId=${CLIENT}&cursor=page-one`,
    );
  });
});

describe('auditApiParams', () => {
  it('puts the same instant on 5 Feb in Dubai and on 4 Feb in Casablanca', () => {
    expect(covers('Asia/Dubai', '2026-02-05', ROW)).toBe(true);
    expect(covers('Asia/Dubai', '2026-02-04', ROW)).toBe(false);
    expect(covers('Africa/Casablanca', '2026-02-04', ROW)).toBe(true);
    expect(covers('Africa/Casablanca', '2026-02-05', ROW)).toBe(false);
  });

  it('uses Dubai midnight as an inclusive instant, with no daylight-saving shift', () => {
    const params = auditApiParams(at({ from: '2026-02-05', to: '2026-02-05' }), 'Asia/Dubai');
    expect(params.get('from')).toBe('2026-02-04T20:00:00.000Z');
    expect(params.get('to')).toBe('2026-02-05T19:59:59.999Z');
    expect(new Date('2026-02-04T20:00:00.000Z') >= new Date(params.get('from') ?? '')).toBe(true);
    expect(new Date('2026-02-05T20:00:00.000Z') <= new Date(params.get('to') ?? '')).toBe(false);
  });

  it('sends a from that is after to, which the api answers with an empty page', () => {
    const params = auditApiParams(at({ from: '2026-02-10', to: '2026-02-01' }), 'Asia/Dubai');
    const from = new Date(params.get('from') ?? '');
    const to = new Date(params.get('to') ?? '');
    expect(from.getTime()).toBeGreaterThan(to.getTime());
    expect(auditQuery.safeParse(Object.fromEntries(params)).success).toBe(true);
  });

  it('passes the cursor through untouched and always asks for one page', () => {
    const cursor = Buffer.from(JSON.stringify(['2026-02-05T00:00:00.123456Z', USER])).toString(
      'base64url',
    );
    const params = auditApiParams(at({ cursor, action: 'auth.login' }), 'Asia/Dubai');
    expect(params.get('cursor')).toBe(cursor);
    expect(params.get('limit')).toBe(String(AUDIT_LIMIT));
    expect(auditQuery.safeParse(Object.fromEntries(params)).success).toBe(true);
  });

  it('falls back to Dubai when the zone is not a real IANA name', () => {
    const bad = auditApiParams(at({ from: '2026-02-05' }), 'Not/AZone');
    const dubai = auditApiParams(at({ from: '2026-02-05' }), AGENCY_ZONE);
    expect(bad.get('from')).toBe(dubai.get('from'));
  });
});

describe('auditZoneInstant', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');

  it('names the chosen day, not today, when the zone abbreviation changes', () => {
    expect(zoneLabel('Africa/Casablanca', 'en', now)).toBe('WET');
    const from = auditZoneInstant(at({ from: '2026-02-04' }), 'Africa/Casablanca', now);
    expect(zoneLabel('Africa/Casablanca', 'en', from)).toBe('GMT+1');
    const to = auditZoneInstant(at({ to: '2026-02-18' }), 'Africa/Casablanca', now);
    expect(zoneLabel('Africa/Casablanca', 'en', to)).toBe('GMT+0');
  });

  it('uses now when the address has no day', () => {
    expect(auditZoneInstant(EMPTY, 'Africa/Casablanca', now).getTime()).toBe(now.getTime());
    expect(auditZoneInstant(at({ from: '2026-02-31' }), 'Asia/Dubai', now).getTime()).toBe(
      now.getTime(),
    );
  });
});

describe('auditZone', () => {
  const projects = [
    { id: CLIENT, timezone: 'Africa/Casablanca' },
    { id: USER, timezone: 'Mars/Olympus' },
  ];

  it('uses the selected client zone, and Dubai when there is none', () => {
    expect(auditZone('', projects)).toBe(AGENCY_ZONE);
    expect(auditZone(CLIENT, projects)).toBe('Africa/Casablanca');
    expect(auditZone(USER, projects)).toBe(AGENCY_ZONE);
    expect(auditZone('33333333-3333-4333-8333-333333333333', projects)).toBe(AGENCY_ZONE);
  });
});
