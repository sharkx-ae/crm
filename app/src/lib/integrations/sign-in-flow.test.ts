import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { endedSignIns, integrationsStore } from '../data/integrations-store.ts';
import { clearForProjectChange, clearForSignOut } from '../data/store-registry.ts';
import { settle } from '../testing/phone.ts';
import { runSignIn, takeReturnLink } from './sign-in-flow.ts';

vi.mock('expo-file-system', async () => (await import('../testing/files.ts')).fakeFileSystem);

const ME = '00000000-0000-4000-8000-000000000001';
const link = (state = 'S', platform = 'meta') =>
  `https://tech.sharkx.ae/api/oauth/${platform}/app?code=C&state=${state}`;

/** A sign-in under way, with the window held open until the test closes it. */
function start(
  o: { state?: string; complete?: () => Promise<unknown>; wait?: () => Promise<void> } = {},
) {
  let close: (r: { type: string; url?: string }) => void = () => undefined;
  const open = vi.fn(
    (_url: string, _to: string) =>
      new Promise<{ type: string; url?: string }>((done) => {
        close = done;
      }),
  );
  const connect = vi.fn(async () => ({
    oauthUrl: `https://platform.example/dialog?state=${o.state ?? 'S'}`,
  }));
  const complete = vi.fn(
    o.complete ?? (async () => ({ connected: true, reason: null, projectId: 'P' })),
  );
  const done = runSignIn({
    platform: 'meta',
    projectId: 'P',
    userId: ME,
    connect,
    open,
    complete: complete as never,
    wait: o.wait ?? (async () => undefined),
  });
  return { done, connect, open, complete, close: (r: { type: string; url?: string }) => close(r) };
}

beforeEach(() => {
  clearForSignOut();
  endedSignIns.clear(); // the tests use the same state again; a real one is never given twice
});

describe('one sign-in (M16 S2)', () => {
  it('opens the platform with the verified address, and finishes with exactly what came back', async () => {
    const s = start();
    await settle();
    expect(s.open).toHaveBeenCalledWith(
      'https://platform.example/dialog?state=S',
      'https://tech.sharkx.ae/api/oauth/meta/app',
    );
    s.close({ type: 'success', url: link() });
    expect(await s.done).toEqual({ kind: 'connected' });
    expect(s.complete).toHaveBeenCalledExactlyOnceWith({ state: 'S', code: 'C' });
    expect(integrationsStore.signIn()).toBeNull();
  });

  it('a second tap while one is under way starts nothing', async () => {
    const first = start();
    const second = start();
    expect(await second.done).toEqual({ kind: 'ignored' });
    expect(second.connect).not.toHaveBeenCalled();
    await settle();
    first.close({ type: 'cancel' });
    expect(await first.done).toEqual({ kind: 'cancelled' });
    expect(first.open).toHaveBeenCalledTimes(1);
  });

  it('closing the window connects nothing', async () => {
    const s = start();
    await settle();
    s.close({ type: 'dismiss' });
    expect(await s.done).toEqual({ kind: 'cancelled' });
    expect(s.complete).not.toHaveBeenCalled();
  });

  it('takes the link the phone opens the app with, once, when the window does not give it (Android)', async () => {
    const s = start();
    await settle();
    const say = vi.fn();
    expect(takeReturnLink(link(), false, say)).toBe('');
    takeReturnLink(link(), false, say);
    s.close({ type: 'success', url: link() });
    expect(await s.done).toEqual({ kind: 'connected' });
    expect(s.complete).toHaveBeenCalledTimes(1);
    // The same link later, from a chat or the history: nothing, and nothing said.
    takeReturnLink(link(), false, say);
    expect(say).not.toHaveBeenCalled();
    expect(s.complete).toHaveBeenCalledTimes(1);
  });

  it('takes a link that arrives just after the window reported itself closed', async () => {
    let arrive: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      arrive = done;
    });
    const complete = vi.fn(async () => ({ connected: true, reason: null, projectId: 'P' }));
    const done = runSignIn({
      platform: 'meta',
      projectId: 'P',
      userId: ME,
      connect: async () => ({ oauthUrl: 'https://platform.example/d?state=S' }),
      open: async () => ({ type: 'dismiss' }),
      complete,
      wait: () => held,
    });
    await settle();
    takeReturnLink(link(), false, vi.fn());
    arrive();
    expect(await done).toEqual({ kind: 'connected' });
  });

  it.each([
    ['another state', link('T')],
    ['another platform', link('S', 'google')],
  ])('a link with %s calls nothing and says it did not start here', async (_why, url) => {
    const s = start();
    await settle();
    const say = vi.fn();
    takeReturnLink(url, false, say);
    expect(say).toHaveBeenCalledExactlyOnceWith('notStarted');
    expect(s.complete).not.toHaveBeenCalled();
    s.close({ type: 'success', url });
    expect(await s.done).toEqual({ kind: 'notStarted' });
    expect(s.complete).not.toHaveBeenCalled();
  });

  it('a link with nothing under way says it did not start here; one that started the app says it expired', () => {
    const say = vi.fn();
    expect(takeReturnLink(link(), false, say)).toBe('');
    expect(say).toHaveBeenLastCalledWith('notStarted');
    expect(takeReturnLink(link(), true, say)).toBe('/');
    expect(say).toHaveBeenLastCalledWith('expired');
  });

  it('never hands a sign-in path to the router, and leaves other links alone', () => {
    const say = vi.fn();
    expect(takeReturnLink('yancrm://api/oauth/meta/app?code=C&state=S', false, say)).toBe('');
    expect(takeReturnLink('yancrm://api/oauth/meta/app?code=C&state=S', true, say)).toBe('/');
    expect(say).not.toHaveBeenCalled();
    expect(takeReturnLink('yancrm://leads', false, say)).toBe('yancrm://leads');
  });

  it.each([
    ['sign-out', clearForSignOut],
    ['another client project', clearForProjectChange],
  ])('%s drops it: the link and the answer then do nothing', async (_why, leave) => {
    const s = start();
    await settle();
    leave();
    expect(await s.done).toEqual({ kind: 'ignored' });
    s.close({ type: 'success', url: link() });
    await settle();
    expect(s.complete).not.toHaveBeenCalled();
    expect(integrationsStore.signIn()).toBeNull();
  });

  it.each([
    ['sign-out', clearForSignOut],
    ['another client project', clearForProjectChange],
  ])('an answer that arrives after %s does nothing', async (_why, leave) => {
    let answer: (v: unknown) => void = () => undefined;
    const s = start({
      complete: () =>
        new Promise((done) => {
          answer = done;
        }),
    });
    await settle();
    s.close({ type: 'success', url: link() });
    await settle();
    leave();
    answer({ connected: true, reason: null, projectId: 'P' });
    expect(await s.done).toEqual({ kind: 'ignored' });
  });

  it('keeps the api’s reason, calls a cancelled platform sign-in cancelled, and hands on a failed call', async () => {
    for (const [reason, projectId, expected] of [
      ['no_pages', 'P', { kind: 'failed', reason: 'no_pages' }],
      ['denied', 'P', { kind: 'cancelled' }],
      // The api did not accept the state: ten minutes went by. The person cancelled nothing.
      ['denied', null, { kind: 'failed', reason: 'code_expired' }],
    ] as const) {
      const s = start({ complete: async () => ({ connected: false, reason, projectId }) });
      await settle();
      s.close({ type: 'success', url: link() });
      expect(await s.done).toEqual(expected);
      endedSignIns.clear();
    }
    const error = new ApiError('INTERNAL', 500);
    const s = start({ complete: async () => Promise.reject(error) });
    await settle();
    s.close({ type: 'success', url: link() });
    expect(await s.done).toEqual({ kind: 'error', error });
    expect(s.complete).toHaveBeenCalledTimes(1); // never tried again by itself
  });

  it('an answer that never came is lost, not refused; before anything was sent it is a plain failure', async () => {
    const error = new ApiError('INTERNAL', 0, { kind: 'timeout' });
    const s = start({ complete: async () => Promise.reject(error) });
    await settle();
    s.close({ type: 'success', url: link() });
    expect(await s.done).toEqual({ kind: 'lost' });
    const failed = runSignIn({
      platform: 'meta',
      projectId: 'P',
      userId: ME,
      connect: async () => Promise.reject(error),
      open: s.open,
      complete: s.complete as never,
    });
    expect(await failed).toEqual({ kind: 'error', error });
  });

  it('its own link, arriving after the end, never says that it did not start here', async () => {
    const say = vi.fn();
    const cancelled = start();
    await settle();
    cancelled.close({ type: 'cancel' });
    await cancelled.done;
    takeReturnLink(link(), false, say);
    // Signed out meanwhile: nothing is said over the sign-in page.
    start({ state: 'S2' });
    await settle();
    clearForSignOut();
    takeReturnLink(link('S2'), false, say);
    expect(say).not.toHaveBeenCalled();
    // Another client project meanwhile: said once, because nothing else told the person.
    start({ state: 'S3' });
    await settle();
    clearForProjectChange();
    takeReturnLink(link('S3'), false, say);
    takeReturnLink(link('S3'), false, say);
    expect(say).toHaveBeenCalledExactlyOnceWith('expired');
  });

  it('a link without a state is refused aloud while the api is still being asked', async () => {
    const s = start();
    const say = vi.fn();
    takeReturnLink('https://tech.sharkx.ae/api/oauth/meta/app?code=C', false, say);
    expect(say).toHaveBeenCalledExactlyOnceWith('notStarted');
    await settle();
    s.close({ type: 'cancel' });
    await s.done;
  });

  // Android: the first tab stays open behind the app, so it can still be finished during the next try.
  it.each([1, 2])(
    'an old link of our own is never completed and is not called foreign (%s tries before)',
    async (before) => {
      const say = vi.fn();
      for (let n = 1; n <= before; n++) {
        const old = start({ state: `OLD${n}` });
        await settle();
        old.close({ type: 'dismiss' });
        await old.done;
      }
      const s = start({ state: 'NEW' });
      await settle();
      expect(takeReturnLink(link('OLD1'), false, say)).toBe('');
      s.close({ type: 'success', url: link('OLD1') });
      expect(await s.done).toEqual({ kind: 'cancelled' });
      expect(s.complete).not.toHaveBeenCalled();
      expect(say).not.toHaveBeenCalled();
    },
  );

  it('an old link of our own does not end the new sign-in: its own link still finishes it', async () => {
    const old = start({ state: 'OLD' });
    await settle();
    old.close({ type: 'dismiss' });
    await old.done;
    let over: () => void = () => undefined;
    const s = start({
      state: 'NEW',
      wait: () =>
        new Promise<void>((done) => {
          over = done;
        }),
    });
    await settle();
    s.close({ type: 'success', url: link('OLD') });
    await settle();
    takeReturnLink(link('NEW'), false, vi.fn());
    over();
    expect(await s.done).toEqual({ kind: 'connected' });
    expect(s.complete).toHaveBeenCalledExactlyOnceWith({ state: 'NEW', code: 'C' });
  });

  it('a used link that arrives again after a project change is not called expired: it may have connected', async () => {
    const s = start({ complete: () => new Promise(() => undefined) }); // the last answer is still on its way
    await settle();
    s.close({ type: 'success', url: link() });
    await settle();
    expect(s.complete).toHaveBeenCalledTimes(1);
    clearForProjectChange();
    const say = vi.fn();
    takeReturnLink(link(), false, say);
    expect(say).not.toHaveBeenCalled();
  });

  it('says nothing to the next person about a sign-in the last person cancelled or finished', async () => {
    const say = vi.fn();
    for (const [state, end] of [
      ['A1', { type: 'cancel' }],
      ['A2', { type: 'success', url: link('A2') }],
    ] as const) {
      const s = start({ state });
      await settle();
      s.close(end);
      await s.done;
    }
    start({ state: 'A3' });
    await settle();
    clearForProjectChange(); // not told yet, and then signed out
    clearForSignOut();
    for (const state of ['A1', 'A2', 'A3']) takeReturnLink(link(state), false, say);
    expect(say).not.toHaveBeenCalled();
  });
});
