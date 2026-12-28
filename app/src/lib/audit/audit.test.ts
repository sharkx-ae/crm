import { describe, expect, it } from 'vitest';
import { knownAuditActions, type PhoneAuditEntry } from '../../contracts/audit.ts';
import { auditQueryFor, auditZone, dayBounds } from './days.ts';
import {
  actionIcon,
  actionText,
  auditItems,
  filterCount,
  peopleList,
  whoLine,
  withCurrent,
} from './present.ts';

describe('filter days to instants', () => {
  it('a Dubai day starts at 20:00 UTC the day before and ends just before 20:00', () => {
    expect(dayBounds('2026-12-20', 'Asia/Dubai')).toEqual({
      from: '2026-12-19T20:00:00.000Z',
      to: '2026-12-20T19:59:59.999Z',
    });
  });
  it('follows a clock change: the day it starts is 23 hours, the day it ends 25', () => {
    expect(dayBounds('2026-03-29', 'Europe/London')).toEqual({
      from: '2026-03-29T00:00:00.000Z',
      to: '2026-03-29T22:59:59.999Z',
    });
    expect(dayBounds('2026-10-25', 'Europe/London')).toEqual({
      from: '2026-10-24T23:00:00.000Z',
      to: '2026-10-25T23:59:59.999Z',
    });
  });
  it('refuses what is not a day, and reads an unknown zone as Dubai', () => {
    expect(dayBounds('2026-02-30', 'Asia/Dubai')).toBeNull();
    expect(dayBounds('20.12.2026', 'Asia/Dubai')).toBeNull();
    expect(dayBounds('2026-12-20', 'Mars/Base')?.from).toBe('2026-12-19T20:00:00.000Z');
  });
  it('uses the chosen client project zone, else Dubai', () => {
    const projects = [{ id: 'p', timezone: 'Europe/London' }];
    expect(auditZone('p', projects)).toBe('Europe/London');
    expect(auditZone(undefined, projects)).toBe('Asia/Dubai');
    expect(auditZone('other', projects)).toBe('Asia/Dubai');
  });
  it('asks for 50 with every filter, and nothing for an empty one', () => {
    expect(auditQueryFor({}, 'Asia/Dubai')).toEqual({ limit: 50 });
    expect(
      auditQueryFor(
        { userId: 'u', action: 'a.b', projectId: 'p', from: '2026-12-20', to: '2026-12-21' },
        'Asia/Dubai',
        'next',
      ),
    ).toEqual({
      userId: 'u',
      action: 'a.b',
      projectId: 'p',
      from: '2026-12-19T20:00:00.000Z',
      to: '2026-12-21T19:59:59.999Z',
      cursor: 'next',
      limit: 50,
    });
  });
});

const entry = (over: Partial<PhoneAuditEntry>): PhoneAuditEntry => ({
  id: 'e',
  at: '2026-12-28T07:00:00.000Z',
  actorKind: 'user',
  actorId: 'u',
  actorName: 'Amira',
  actorRole: 'manager',
  projectId: 'p',
  projectName: 'Skyline',
  action: 'lead.created',
  entity: null,
  entityId: null,
  ...over,
});

describe('how an entry reads', () => {
  it('has a sentence for every known action, and a readable form of an unknown code', () => {
    for (const action of knownAuditActions) expect(actionText(action)).not.toBe(action);
    expect(actionText('lead.status_changed')).toBe('Marked a lead');
    expect(actionText('invoice.sent')).toBe('Invoice sent');
    expect(actionText('wa_call.was_missed')).toBe('Wa call was missed');
  });
  it('picks an icon by the action', () => {
    expect(
      ['lead.exported', 'auth.login', 'integration.connected', 'integration.health_changed'].map(
        actionIcon,
      ),
    ).toEqual(['share', 'lock', 'plug', 'pulse']);
    expect(actionIcon('invoice.sent')).toBe('info');
  });
  it('names who and the client project once', () => {
    expect(whoLine(entry({}))).toBe('Amira · Skyline');
    expect(whoLine(entry({ actorKind: 'client' }))).toBe('Client user (Amira, Skyline)');
    expect(whoLine(entry({ actorKind: 'system', actorName: null }))).toBe('System · Skyline');
    expect(whoLine(entry({ actorName: null, projectName: null }))).toBe('Unknown user');
    expect(whoLine(entry({ actorKind: 'client', actorName: null }))).toBe('Unknown user · Skyline');
  });
  it('groups by the day of the named zone', () => {
    const items = auditItems(
      [
        entry({ id: '1', at: '2026-12-27T20:00:00.000Z' }),
        entry({ id: '2', at: '2026-12-27T19:59:00.000Z' }),
        entry({ id: '3', at: '2026-12-01T10:00:00.000Z' }),
      ],
      'Asia/Dubai',
      new Date('2026-12-28T08:00:00.000Z'),
    );
    expect(items.map((i) => ('day' in i ? i.day : `${i.id} ${i.time}`))).toEqual([
      'Today',
      '1 00:00',
      'Yesterday',
      '2 23:59',
      '1 Dec 2026',
      '3 14:00',
    ]);
  });
  it('Yesterday is the calendar day before, also in the hour after a 23-hour day', () => {
    // London, 30 March 00:30: 24 hours earlier is still 28 March.
    const items = auditItems(
      [
        entry({ id: '1', at: '2026-03-29T12:00:00.000Z' }),
        entry({ id: '2', at: '2026-03-28T12:00:00.000Z' }),
      ],
      'Europe/London',
      new Date('2026-03-29T23:30:00.000Z'),
    );
    expect(items.flatMap((i) => ('day' in i ? [i.day] : []))).toEqual(['Yesterday', '28 Mar 2026']);
  });
  it('a filter that is set keeps a name when its client project is not listed', () => {
    const all = [{ value: '', label: 'All' }];
    expect(withCurrent(all, 'gone', 'Selected')).toEqual([
      ...all,
      { value: 'gone', label: 'Selected' },
    ]);
    expect(withCurrent(all, undefined, 'Selected')).toEqual(all);
    expect(withCurrent(all, '', 'Selected')).toEqual(all);
  });
  it('lists each person once and counts the filters that are set', () => {
    const a = { id: 'a', name: 'A' };
    expect(peopleList([a], [a, { id: 'b', name: 'B' }])).toEqual([a, { id: 'b', name: 'B' }]);
    expect(filterCount(null)).toBe(0);
    expect(filterCount({ userId: 'a', action: undefined, from: '2026-12-20' })).toBe(2);
  });
});
