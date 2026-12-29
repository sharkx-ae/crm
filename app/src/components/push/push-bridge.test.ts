import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pushState } from '../../lib/push/push-state.ts';
import { mount } from '../../lib/testing/hooks.ts';
import { PushBridge } from './push-bridge.tsx';

// The bridge itself, with push switched on and the phone's notifications, the router and the providers replaced: that
// the pieces of open-tap.ts are really connected (M23-09, M23-44).
type Response = { notification: { request: { identifier: string; content: { data: unknown } } } };
const phone = vi.hoisted(() => ({
  last: null as unknown,
  listeners: new Set<(r: unknown) => void>(),
  registered: 0,
}));
const app = vi.hoisted(() => ({
  pathname: '/',
  status: 'signedIn',
  project: { status: 'loading' } as unknown,
  went: [] as string[],
}));
vi.mock('react', async (load) =>
  (await import('../../lib/testing/hooks.ts')).fakeReact(await load()),
);
const router = vi.hoisted(() => ({
  navigate: (to: string) => app.went.push(to),
  push: (to: { pathname: string }) => app.went.push(to.pathname),
}));
vi.mock('expo-router', () => ({ useRouter: () => router, usePathname: () => app.pathname }));
const session = vi.hoisted(() => ({ api: {} }));
vi.mock('../../lib/session/session-context.tsx', () => ({
  useSession: () => ({ state: { status: app.status }, api: session.api }),
}));
vi.mock('../../lib/session/project-context.tsx', () => ({ useProject: () => app.project }));
vi.mock('../../lib/push/device.ts', () => ({
  pushPossible: () => true,
  reRegister: async () => {
    phone.registered += 1;
  },
  loadNotifications: async () => ({
    getLastNotificationResponse: () => phone.last,
    clearLastNotificationResponse: () => {
      phone.last = null;
    },
    addNotificationResponseReceivedListener: (l: (r: unknown) => void) => {
      phone.listeners.add(l);
      return { remove: () => phone.listeners.delete(l) };
    },
  }),
}));

const P = '11111111-1111-4111-8111-111111111111';
const lead = (identifier: string): Response => ({
  notification: {
    request: { identifier, content: { data: { kind: 'new_lead', projectId: P, refId: P } } },
  },
});
const ready = (id = 'mine') => ({ status: 'ready', open: async () => id === 'mine' });
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  phone.last = null;
  phone.listeners.clear();
  phone.registered = 0;
  Object.assign(app, { pathname: '/', status: 'signedIn', project: { status: 'loading' } });
  app.went = [];
  pushState.set(null);
});
const show = async (bridge: { render: () => void }, next: Partial<typeof app>) => {
  Object.assign(app, next);
  bridge.render();
  await settle();
};

describe('PushBridge', () => {
  it.each([
    ['the start page last', { project: ready() }, { pathname: '/overview' }],
    ['the project list last', { pathname: '/overview' }, { project: ready() }],
  ])('a tap that started the app waits for both, %s, and opens its lead once', async (_n, a, b) => {
    phone.last = lead('n1');
    const bridge = mount(PushBridge);
    await show(bridge, a);
    expect(app.went).toEqual([]);
    await show(bridge, b);
    expect(app.went).toEqual(['/lead/[id]']);
    // The bridge starts again in the same run of the app: the tap is used up.
    bridge.unmount();
    mount(PushBridge);
    await settle();
    expect(app.went).toEqual(['/lead/[id]']);
  });

  it('a tap the phone tells twice, kept and again to the listener, opens one screen', async () => {
    phone.last = lead('n1');
    Object.assign(app, { pathname: '/overview', project: ready() });
    mount(PushBridge);
    await settle();
    for (const l of phone.listeners) l(lead('n1'));
    await settle();
    expect(app.went).toEqual(['/lead/[id]']);
  });

  it('a tap from a signed-out phone waits for the sign-in and opens after it', async () => {
    phone.last = lead('n1');
    Object.assign(app, { status: 'signedOut', pathname: '/sign-in' });
    const bridge = mount(PushBridge);
    await settle();
    expect(phone.registered).toBe(0);
    await show(bridge, { status: 'signedIn' });
    expect(app.went).toEqual([]);
    await show(bridge, { pathname: '/overview', project: ready() });
    expect(app.went).toEqual(['/lead/[id]']);
  });

  it('a client project the person cannot open leads to Overview', async () => {
    phone.last = lead('n1');
    Object.assign(app, { pathname: '/overview', project: ready('lost') });
    mount(PushBridge);
    await settle();
    expect(app.went).toEqual(['/overview']);
  });

  it('a session that ends by itself: the token is forgotten, and a waiting tap opens nothing for the next person', async () => {
    Object.assign(app, { pathname: '/overview' });
    const bridge = mount(PushBridge);
    await settle();
    pushState.set('token');
    for (const l of phone.listeners) l(lead('n1')); // waits for the list
    await show(bridge, { status: 'signedOut', pathname: '/sign-in' });
    expect(pushState.get()).toBeNull();
    expect(phone.listeners.size).toBe(0);
    await show(bridge, { status: 'signedIn', pathname: '/overview', project: ready() });
    expect(app.went).toEqual([]);
    expect(phone.registered).toBe(2);
  });
});
