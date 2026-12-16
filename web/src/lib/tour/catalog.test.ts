import { describe, expect, it } from 'vitest';
import tour from '../../../messages/en/tour.json';
import type { Role } from '../../contracts/common.ts';
import { TOUR_STEP_COUNT } from '../../contracts/tour.ts';
import { visibleNav } from '../nav/config.ts';
import { isArrivalLink, isTourHome, openingPhase, welcomeSteps } from './catalog.ts';

const roles: Role[] = ['super_admin', 'manager', 'client'];

function read(key: string): string | undefined {
  const parts = key.split('.');
  let node: unknown = tour;
  for (const part of parts) {
    if (typeof node !== 'object' || node === null || !(part in node)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

describe('welcome catalogue', () => {
  it('each role sees only its own steps, and the count matches the contract', () => {
    for (const role of roles) {
      const steps = welcomeSteps(role, true);
      expect(steps, role).toHaveLength(TOUR_STEP_COUNT.welcome[role]);
      expect(new Set(steps.map((step) => step.id)).size, role).toBe(steps.length);
      for (const step of steps) {
        expect(step.roles, step.id).toContain(role);
        expect(read(step.titleKey), step.titleKey).toEqual(expect.any(String));
        expect(read(step.bodyKey), step.bodyKey).toEqual(expect.any(String));
      }
    }
  });

  it('a rail target is an item that role can see, and a hidden item is never a step', () => {
    for (const role of roles) {
      for (const area of ['agency', 'project'] as const) {
        const visible = new Set<string>(
          visibleNav(role, area).flatMap((group) => group.items.map((item) => item.key)),
        );
        for (const step of welcomeSteps(role, true)) {
          if (step.area !== area || !step.nav) continue;
          expect(visible.has(step.nav), `${role} ${step.nav}`).toBe(true);
          const target = step.target ?? '';
          if (target.startsWith('rail.')) {
            expect(visible.has(target.slice('rail.'.length)), target).toBe(true);
          }
        }
      }
    }
    expect(welcomeSteps('manager', true).some((step) => step.nav === 'team')).toBe(false);
    expect(welcomeSteps('client', true).some((step) => step.nav === 'pipeline')).toBe(false);
  });

  it('drops project steps until there is a project', () => {
    const client = welcomeSteps('client', false).map((step) => step.id);
    expect(client).toEqual(['welcome', 'finish']);
    expect(welcomeSteps('manager', false).some((step) => step.area === 'project')).toBe(false);
  });

  it('does not start on an email link, and a finished tour stays finished', () => {
    const done = [
      { tourId: 'welcome' as const, version: 1, status: 'completed' as const, stepIndex: 6 },
    ];
    expect(openingPhase(done, '/clients', '')).toEqual({ mode: 'off' });
    expect(openingPhase([], '/p/x/leads', 'lead=1')).toEqual({ mode: 'deferred' });
    expect(openingPhase([], '/p/x/inbox', '')).toEqual({ mode: 'deferred' });
    expect(openingPhase([], '/clients', '')).toEqual({ mode: 'run', step: 0 });
    expect(
      openingPhase(
        [{ tourId: 'welcome', version: 1, status: 'in_progress', stepIndex: 3 }],
        '/clients',
        '',
      ),
    ).toEqual({ mode: 'run', step: 3 });
    expect(openingPhase(null, '/clients', '')).toEqual({ mode: 'off' });
    expect(isArrivalLink('/p/abc/leads', '')).toBe(true);
    expect(isTourHome('/p/abc/overview', 'client')).toBe(true);
    expect(isTourHome('/clients', 'manager')).toBe(true);
    expect(isTourHome('/clients', 'client')).toBe(false);
  });
});
