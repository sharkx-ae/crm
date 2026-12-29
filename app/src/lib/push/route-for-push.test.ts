import { describe, expect, it } from 'vitest';
import { projectOfPush, routeForPush } from './route-for-push.ts';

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

  it('a connection alert opens the connectors of its client project, and the Overview without one (M16 S1)', () => {
    expect(routeForPush({ kind: 'connection_issue', projectId: P, refId: R })).toEqual({
      pathname: '/integrations',
    });
    expect(routeForPush({ kind: 'connection_issue', projectId: 'nope', refId: R })).toEqual({
      pathname: '/overview',
    });
    expect(projectOfPush({ kind: 'connection_issue', projectId: P, refId: R })).toBe(P);
  });

  it('an unknown kind or no data opens the Overview', () => {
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

describe('projectOfPush', () => {
  it('gives the client project of any kind, the inbox one included (it has no ids in its route)', () => {
    expect(projectOfPush({ kind: 'new_message', projectId: P, refId: null })).toBe(P);
    expect(projectOfPush({ kind: 'new_lead', projectId: P, refId: R })).toBe(P);
    expect(projectOfPush({ kind: 'task_due', projectId: P, refId: R })).toBe(P);
  });

  it('gives null for a missing, non-UUID or non-string project, so a forged payload selects nothing', () => {
    expect(projectOfPush(undefined)).toBeNull();
    expect(projectOfPush({})).toBeNull();
    expect(projectOfPush({ kind: 'new_message', projectId: '../more' })).toBeNull();
    expect(projectOfPush({ kind: 'new_message', projectId: 42 })).toBeNull();
  });

  it('M11: both ticket kinds open the ticket with its project, and never change the project chosen in the app', () => {
    for (const kind of ['ticket_new', 'ticket_status']) {
      expect(routeForPush({ kind, projectId: P, refId: R })).toEqual({
        pathname: '/support/[id]',
        params: { id: R, projectId: P },
      });
      expect(projectOfPush({ kind, projectId: P, refId: R })).toBeNull();
      // a missing or bad id opens the Overview, as for every other kind
      expect(routeForPush({ kind, projectId: P, refId: null })).toEqual({ pathname: '/overview' });
      expect(routeForPush({ kind, projectId: P, refId: '../more' })).toEqual({
        pathname: '/overview',
      });
      expect(routeForPush({ kind, projectId: 'x', refId: R })).toEqual({ pathname: '/overview' });
    }
  });
});
