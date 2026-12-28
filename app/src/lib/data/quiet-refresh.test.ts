import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { mount } from '../testing/hooks.ts';
import { useKeptResource } from './use-kept-resource.ts';
import { usePagedList } from './use-paged-list.ts';
import { useResource } from './use-resource.ts';

const toast = vi.hoisted(() => vi.fn());
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('../nav/use-still-open.ts', () => {
  const open = () => true;
  return { useStillOpen: () => open };
});
vi.mock('../../components/ui/toast.tsx', () => ({ useToast: () => toast }));

const offline = new ApiError('INTERNAL', 0, { kind: 'network' });
const settle = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => toast.mockClear());

// Both hooks, seen the same way: what is on screen, and the two ways to ask again.
const hooks = {
  useResource: (key: string, load: () => Promise<string>) => {
    const { reload, refresh, ...state } = useResource(key, load);
    return { state, reload, refresh };
  },
  useKeptResource,
};

describe.each(Object.entries(hooks))('%s: a refresh that fails (M23-21)', (_name, useIt) => {
  const open = async () => {
    const load = vi.fn(async () => 'first');
    let key = 'a';
    const screen = mount(() => useIt(key, load));
    expect(screen.now().state.status).toBe('loading');
    await settle();
    const change = (k: string) => {
      key = k;
      screen.render();
    };
    return { screen, load, change };
  };

  it('keeps what is on screen and says it could not be refreshed', async () => {
    const { screen, load } = await open();
    load.mockRejectedValueOnce(offline);
    const running = screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'ready', data: 'first' }); // no loading state either
    await running;
    expect(screen.now().state).toMatchObject({ status: 'ready', data: 'first' });
    expect(toast.mock.calls).toEqual([[t('states.error.refreshFailed'), 'error']]);
  });

  it('shows the new answer when it works, and says nothing', async () => {
    const { screen, load } = await open();
    load.mockResolvedValueOnce('second');
    await screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'ready', data: 'second' });
    expect(toast).not.toHaveBeenCalled();
  });

  it('a load for another key, or Try again, that fails does show the error', async () => {
    const { screen, load, change } = await open();
    load.mockRejectedValueOnce(offline);
    change('b');
    await settle();
    expect(screen.now().state).toMatchObject({ status: 'error', error: offline });
    load.mockRejectedValueOnce(offline);
    screen.now().reload();
    await settle();
    expect(screen.now().state.status).toBe('error');
    expect(toast).not.toHaveBeenCalled();
  });

  it('takes away what is deleted, or not for this person any more', async () => {
    const { screen, load } = await open();
    const gone = new ApiError('NOT_FOUND', 404);
    load.mockRejectedValueOnce(gone);
    await screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'error', error: gone });
    expect(toast).not.toHaveBeenCalled();
  });

  it('says nothing for an answer of a session that is gone', async () => {
    const { screen, load } = await open();
    load.mockRejectedValueOnce(new ApiError('INTERNAL', 0, { kind: 'stale' }));
    await screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'ready', data: 'first' });
    expect(toast).not.toHaveBeenCalled();
  });

  it('says nothing when the answer itself ended the session: the sign-in page is on screen (M23-50)', async () => {
    const { screen, load } = await open();
    load.mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    await screen.now().refresh();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('a list whose refresh fails (M23-21)', () => {
  const open = async () => {
    const page = { rows: [{ id: 'sam' }], total: 1, extra: null };
    const load = vi.fn(async () => page);
    const screen = mount(() => usePagedList('p1', load));
    await settle();
    expect(screen.now().state.rows).toHaveLength(1);
    return { screen, load };
  };

  it('keeps the rows on a bad connection and says so', async () => {
    const { screen, load } = await open();
    load.mockRejectedValueOnce(offline);
    await screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'ready', rows: [{ id: 'sam' }] });
    expect(toast.mock.calls).toEqual([[t('states.error.refreshFailed'), 'error']]);
  });

  it('takes the rows away when the list is not for this person any more', async () => {
    const { screen, load } = await open();
    const closed = new ApiError('FORBIDDEN', 403);
    load.mockRejectedValueOnce(closed);
    await screen.now().refresh();
    expect(screen.now().state).toMatchObject({ status: 'error', rows: [], error: closed });
    expect(toast).not.toHaveBeenCalled();
  });

  it('says nothing when the answer itself ended the session (M23-50)', async () => {
    const { screen, load } = await open();
    load.mockRejectedValueOnce(new ApiError('UNAUTHENTICATED', 401));
    await screen.now().refresh();
    expect(toast).not.toHaveBeenCalled();
  });
});
