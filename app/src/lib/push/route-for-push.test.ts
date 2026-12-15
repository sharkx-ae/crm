import { describe, expect, it } from 'vitest';
import { routeForPush } from './route-for-push.ts';

const P = '00000000-0000-4000-8000-000000000001';
const R = '00000000-0000-4000-8000-000000000002';

describe('routeForPush', () => {
  it('a lead notification opens the lead, a task one the task, a message one the inbox', () => {
    expect(routeForPush({ kind: 'new_lead', projectId: P, refId: R })).toEqual({
      pathname: '/lead/[id]',
      params: { id: R, projectId: P },
    });
    for (const kind of ['no_reply', 'rule', 'client_marked']) {
      expect(routeForPush({ kind, projectId: P, refId: R }).pathname).toBe('/lead/[id]');
    }
    expect(routeForPush({ kind: 'task_due', projectId: P, refId: R })).toEqual({
      pathname: '/task/[id]',
      params: { id: R, projectId: P },
    });
    expect(routeForPush({ kind: 'new_message', projectId: P, refId: null })).toEqual({
      pathname: '/inbox',
    });
  });

  it('a connection alert, an unknown kind or no data opens the Overview', () => {
    expect(routeForPush({ kind: 'connection_issue', projectId: P, refId: R })).toEqual({
      pathname: '/overview',
    });
    expect(routeForPush({ kind: 'something_new', projectId: P, refId: R })).toEqual({
      pathname: '/overview',
    });
    expect(routeForPush(undefined)).toEqual({ pathname: '/overview' });
    expect(routeForPush({})).toEqual({ pathname: '/overview' });
  });

  it('an id that is not a UUID never becomes part of a route (a forged payload cannot steer the app)', () => {
    expect(routeForPush({ kind: 'new_lead', projectId: P, refId: '../more' })).toEqual({
      pathname: '/overview',
    });
    expect(routeForPush({ kind: 'task_due', projectId: 'x', refId: R })).toEqual({
      pathname: '/overview',
    });
    expect(routeForPush({ kind: 'new_lead', projectId: P, refId: 42 })).toEqual({
      pathname: '/overview',
    });
  });
});
