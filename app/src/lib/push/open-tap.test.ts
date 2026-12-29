import { beforeEach, describe, expect, it } from 'vitest';
import { createTapOpener, type TapProjects } from './open-tap.ts';
import { pushState } from './push-state.ts';

const P = '11111111-1111-4111-8111-111111111111';
const L = '22222222-2222-4222-8222-222222222222';
const LEAD = { kind: 'new_lead', projectId: P, refId: L };
const OPENED_LEAD = `push /lead/[id] ${L}`;

const loading: TapProjects = { status: 'loading' };
const ready = (opens = true): TapProjects => ({ status: 'ready', open: async () => opens });
const tick = () => new Promise((r) => setTimeout(r, 0));

let did: string[] = [];
const router = {
  navigate: (to: string) => did.push(`navigate ${to}`),
  push: (to: { pathname: string; params?: { id: string } }) =>
    did.push(`push ${to.pathname}${to.params ? ` ${to.params.id}` : ''}`),
};
beforeEach(() => {
  did = [];
});

describe('a tap that starts the app (M23-44)', () => {
  it('waits for the start page also when the list is there first', async () => {
    const o = createTapOpener();
    o.see('/', ready());
    void o.open(LEAD, router);
    await tick();
    expect(did).toEqual([]); // the start page would replace it with Overview
    o.see('/overview', ready());
    await tick();
    expect(did).toEqual([OPENED_LEAD]);
  });

  it('waits for the list also when the start page has gone on first', async () => {
    const o = createTapOpener();
    o.see('/', loading);
    void o.open(LEAD, router);
    o.see('/overview', loading);
    await tick();
    expect(did).toEqual([]);
    o.see('/overview', ready());
    await tick();
    expect(did).toEqual([OPENED_LEAD]);
  });

  it.each([
    [{ kind: 'new_message', projectId: P, refId: L }, 'navigate /inbox'],
    [{ kind: 'connection_issue', projectId: P, refId: L }, 'push /integrations'],
    [{ kind: 'task_due', projectId: P, refId: L }, `push /task/[id] ${L}`],
    [{ kind: 'ticket_new', projectId: P, refId: L }, `push /support/[id] ${L}`],
  ])('%o waits for the start page too', async (data, want) => {
    const o = createTapOpener();
    o.see('/', ready());
    void o.open(data, router);
    await tick();
    expect(did).toEqual([]);
    o.see('/overview', ready());
    await tick();
    expect(did).toEqual([want]);
  });

  it('after a sign-in it waits for the sign-in screens to hand over', async () => {
    const o = createTapOpener();
    o.see('/sign-in', ready());
    void o.open(LEAD, router);
    o.see('/code', ready());
    o.see('/forgot-password', ready());
    await tick();
    expect(did).toEqual([]);
  });
});

describe('a tap while the app is open', () => {
  it('opens at once', async () => {
    const o = createTapOpener();
    o.see('/leads', ready());
    await o.open(LEAD, router);
    expect(did).toEqual([OPENED_LEAD]);
  });

  it.each([ready(false), { status: 'error' } as TapProjects])(
    'goes to Overview when the project cannot be chosen (%o)',
    async (list) => {
      const o = createTapOpener();
      o.see('/leads', list);
      await o.open(LEAD, router);
      expect(did).toEqual(['navigate /overview']);
    },
  );

  it('only the newest of two waiting taps opens', async () => {
    const o = createTapOpener();
    o.see('/', ready());
    void o.open(LEAD, router);
    void o.open({ kind: 'new_message', projectId: P }, router);
    o.see('/overview', ready());
    await tick();
    expect(did).toEqual(['navigate /inbox']);
  });
});

describe('the session ends (M23-09)', () => {
  it('a waiting tap opens nothing for the next person', async () => {
    const o = createTapOpener();
    o.see('/overview', loading);
    void o.open(LEAD, router);
    await tick();
    o.signedOut();
    o.see('/overview', ready());
    await tick();
    expect(did).toEqual([]);
  });

  it("this phone's push token is forgotten", () => {
    pushState.set('token');
    createTapOpener().signedOut();
    expect(pushState.get()).toBeNull();
  });
});
