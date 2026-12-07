import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type AuditEntry, knownAuditActions } from '../contracts/audit.ts';
import { actionLabel, actorLine, toAuditTable } from './audit-present.ts';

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

describe('toAuditTable', () => {
  it('keeps the table columns and drops meta, the role and the entity id', () => {
    const entityId = '33333333-3333-4333-8333-333333333333';
    const table = toAuditTable({
      entries: [entry({ entityId, actorRole: 'manager' })],
      nextCursor: 'next',
    });
    expect(table.nextCursor).toBe('next');
    expect(table.entries).toEqual([
      {
        id: USER,
        at: '2026-02-04T20:30:00.000Z',
        actorKind: 'user',
        actorId: USER,
        actorName: 'Nora',
        projectId: null,
        projectName: null,
        action: 'lead.status_changed',
      },
    ]);
    const json = JSON.stringify(table);
    expect(json).not.toContain('Asked for Sara');
    expect(json).not.toContain('ds_998877');
    expect(json).not.toContain('sara@clinic.test');
    expect(json).not.toContain(entityId);
    expect(json).not.toContain('manager');
    expect(table.entries[0]).not.toHaveProperty('meta');
  });
});

describe('actionLabel', () => {
  it('uses the catalog label, and the raw key when the catalog has none', () => {
    expect(actionLabel('lead.status_changed', actionT)).toBe('Marked a lead');
    expect(actionLabel('user.locale_changed', actionT)).toBe('user.locale_changed');
  });

  it('every known action has an English sentence', () => {
    const catalog = JSON.parse(
      readFileSync(new URL('../../messages/en/audit.json', import.meta.url), 'utf8'),
    ) as { actions: Record<string, Record<string, string>> };
    for (const action of knownAuditActions) {
      const [group, name] = action.split('.');
      expect(catalog.actions[group ?? '']?.[name ?? ''], action).toEqual(expect.any(String));
    }
  });

  it('never includes the row meta', () => {
    const label = actionLabel(entry({}).action, actionT);
    expect(label).toBe('Marked a lead');
    expect(label).not.toContain('Asked for Sara');
    expect(label).not.toContain('ds_998877');
    expect(label).not.toContain('sara@clinic.test');
  });
});
