import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '../contracts/audit.ts';
import { actionLabel, actorLine } from './audit-present.ts';

const USER = '11111111-1111-4111-8111-111111111111';

const actorT = (key: string, values?: { name?: string; client?: string }) => {
  if (key === 'system') return 'System';
  if (key === 'unknown') return 'Unknown user';
  if (key === 'clientUser') return `Client user (${values?.name}, ${values?.client})`;
  return key;
};

const labels: Record<string, string> = { 'lead.status_changed': 'Marked a lead' };
const actionT = Object.assign((key: string) => labels[key] ?? key, {
  has: (key: string) => Object.hasOwn(labels, key),
});

const entry = (over: Partial<AuditEntry>): AuditEntry => ({
  id: USER,
  at: '2026-02-04T20:30:00.000Z',
  actorKind: 'user',
  actorId: USER,
  actorName: 'Nora',
  actorRole: 'manager',
  projectId: null,
  projectName: null,
  action: 'lead.status_changed',
  entity: 'lead',
  entityId: USER,
  meta: {
    reason: 'Asked for Sara',
    datasetId: 'ds_998877',
    leak: 'sara@clinic.test',
  },
  ...over,
});

describe('actorLine', () => {
  it('names a staff user, a client user with their client, and the system', () => {
    expect(actorLine(entry({ actorKind: 'user', actorName: 'Nora' }), actorT)).toBe('Nora');
    expect(
      actorLine(entry({ actorKind: 'client', actorName: 'Nora', projectName: 'Lumière' }), actorT),
    ).toBe('Client user (Nora, Lumière)');
    expect(actorLine(entry({ actorKind: 'system', actorName: null, actorId: null }), actorT)).toBe(
      'System',
    );
  });

  it('uses a plain name when a client actor has no client, and Unknown user when the name is missing', () => {
    expect(
      actorLine(entry({ actorKind: 'client', actorName: 'Nora', projectName: null }), actorT),
    ).toBe('Nora');
    expect(
      actorLine(entry({ actorKind: 'client', actorName: '   ', projectName: 'Lumière' }), actorT),
    ).toBe('Unknown user');
    expect(actorLine(entry({ actorKind: 'user', actorName: null }), actorT)).toBe('Unknown user');
  });

  it('does not read meta, so a reason, a dataset id or an email never appears', () => {
    const line = actorLine(
      entry({ actorKind: 'client', actorName: 'Nora', projectName: 'Lumière' }),
      actorT,
    );
    expect(line).toBe('Client user (Nora, Lumière)');
    expect(line).not.toContain('Asked for Sara');
    expect(line).not.toContain('ds_998877');
    expect(line).not.toContain('sara@clinic.test');
    expect(line).not.toContain(USER);
  });
});

describe('actionLabel', () => {
  it('uses the catalog label, and the raw key when the catalog has none', () => {
    expect(actionLabel('lead.status_changed', actionT)).toBe('Marked a lead');
    expect(actionLabel('user.locale_changed', actionT)).toBe('user.locale_changed');
  });

  it('never includes the row meta', () => {
    const label = actionLabel(entry({}).action, actionT);
    expect(label).toBe('Marked a lead');
    expect(label).not.toContain('Asked for Sara');
    expect(label).not.toContain('ds_998877');
    expect(label).not.toContain('sara@clinic.test');
  });
});
