import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disk } from '../testing/files.ts';
import { draw } from '../testing/hooks.ts';
import { OTHER_PROJECT, PROJECT, settle } from '../testing/phone.ts';

// The real provider with the real list of stores behind it: what is emptied, and when (M23-46).
const session = vi.hoisted(() => ({ status: 'signedOut' }));
const api = vi.hoisted(() => ({ projects: vi.fn() }));
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('expo-file-system', async () => (await import('../testing/files.ts')).fakeFileSystem);
vi.mock('./session-context.tsx', () => ({
  useSession: () => ({ state: session, api, onNotFound }),
}));
const { onNotFound, notFound } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    onNotFound: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    notFound: () => {
      for (const l of listeners) l();
    },
  };
});

const { ProjectProvider, useProject } = await import('./project-context.tsx');
const { leadStore } = await import('../data/lead-store.ts');
const { integrationsStore } = await import('../data/integrations-store.ts');
const { faviconCache } = await import('../clients/favicon.ts');

const option = (id: string) => ({ id, name: id, timezone: 'UTC', role: 'manager' });
let project: ReturnType<typeof useProject>;
const Reader = () => {
  project = useProject();
  return null;
};
const app = () =>
  draw(() => ({ type: ProjectProvider, props: { children: { type: Reader, props: {} } } }));
const chosen = () => (project.status === 'ready' ? project.project?.id : null);
const loadIcon = vi.fn(async () => ({ mediaType: 'image/png', bytes: 'AA' }));
const icon = () =>
  faviconCache.get({ id: PROJECT, hasFavicon: true, faviconAt: 'x' } as never, loadIcon as never);

let tree: ReturnType<typeof app>;
beforeEach(async () => {
  session.status = 'signedIn';
  api.projects.mockResolvedValue({ options: [option(PROJECT), option(OTHER_PROJECT)] });
  tree = app();
  await settle();
  expect(chosen()).toBe(PROJECT);
  // What a person leaves in memory while they work.
  leadStore.set('lead-1', {} as never);
  integrationsStore.setAttention('all');
  await icon();
  loadIcon.mockClear();
});
afterEach(() => {
  tree.unmount();
  vi.clearAllMocks();
});
const kept = async () => {
  await icon();
  return {
    lead: leadStore.get('lead-1') !== undefined,
    connections: integrationsStore.get().attention === 'all',
    favicon: loadIcon.mock.calls.length === 0,
  };
};

describe('what leaves memory with a client project or a session (M23-46)', () => {
  it('another client project: its leads go, what is about every client project stays', async () => {
    if (project.status === 'ready') project.select(OTHER_PROJECT);
    tree.all();
    expect(chosen()).toBe(OTHER_PROJECT);
    expect(await kept()).toEqual({ lead: false, connections: true, favicon: true });
  });

  it('a client project that was taken away counts as another one', async () => {
    api.projects.mockResolvedValue({ options: [option(OTHER_PROJECT)] });
    notFound();
    await settle();
    expect(chosen()).toBe(OTHER_PROJECT);
    expect((await kept()).lead).toBe(false);
  });

  it('the same client project read again: everything stays', async () => {
    project.reload();
    await settle();
    expect(chosen()).toBe(PROJECT);
    expect(await kept()).toEqual({ lead: true, connections: true, favicon: true });
  });

  it('the last client project was taken away: nothing of it stays, also without another one (R-M7)', async () => {
    api.projects.mockResolvedValue({ options: [] });
    notFound();
    await settle();
    expect(project.status).toBe('ready');
    expect(chosen()).toBeUndefined();
    expect((await kept()).lead).toBe(false);
  });

  it('a sign-out empties all of it, and the files left on the phone', async () => {
    disk.files.add(`${disk.cache}DocumentPicker/a.csv`);
    session.status = 'signedOut';
    tree.render();
    expect(await kept()).toEqual({ lead: false, connections: false, favicon: false });
    expect(disk.files.size).toBe(0);
  });
});

describe('the list is read again while the person works (R-M6)', () => {
  it('what is on screen stays until the answer comes, so no form is taken away', async () => {
    let answer: (v: unknown) => void = () => undefined;
    api.projects.mockReturnValue(
      new Promise((r) => {
        answer = r;
      }),
    );
    project.reload();
    tree.all();
    expect(chosen()).toBe(PROJECT);
    answer({ options: [{ ...option(PROJECT), timezone: 'Asia/Dubai' }] });
    await settle();
    expect(project.status === 'ready' && project.project?.timezone).toBe('Asia/Dubai');
  });

  it('a new client project is waited for: the first one of the list is never shown in its place', async () => {
    let answer: (v: unknown) => void = () => undefined;
    api.projects.mockReturnValue(
      new Promise((r) => {
        answer = r;
      }),
    );
    project.reload('new');
    tree.all();
    expect(project.status).toBe('loading');
    answer({ options: [option(PROJECT), option('new')] });
    await settle();
    expect(chosen()).toBe('new');
  });

  it('a request that fails takes nothing away, and the list is asked for again until it comes (R-M17)', async () => {
    vi.useFakeTimers();
    try {
      api.projects.mockRejectedValue(new Error('offline'));
      project.reload();
      tree.all();
      await vi.advanceTimersByTimeAsync(0);
      expect(chosen()).toBe(PROJECT);
      api.projects.mockResolvedValue({
        options: [{ ...option(PROJECT), name: 'New name' }, option(OTHER_PROJECT)],
      });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(project.status === 'ready' && project.project?.name).toBe('New name');
      const asked = api.projects.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(api.projects).toHaveBeenCalledTimes(asked); // it came: no more asking
    } finally {
      vi.useRealTimers();
    }
  });

  it('failed reads make one chain of tries, a project taken away meanwhile goes at the next 404, and a sign-out ends it', async () => {
    vi.useFakeTimers();
    try {
      api.projects.mockRejectedValue(new Error('offline'));
      for (let i = 0; i < 3; i++) {
        project.reload();
        tree.all();
        await vi.advanceTimersByTimeAsync(5_000);
      }
      const asked = api.projects.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(api.projects.mock.calls.length - asked).toBe(4); // one each 15 s, not three
      // Between two tries the api answers 404 for the open one: the list is read at once, not after 15 s.
      api.projects.mockResolvedValue({ options: [option(OTHER_PROJECT)] });
      notFound();
      await vi.advanceTimersByTimeAsync(0);
      expect(chosen()).toBe(OTHER_PROJECT);
      expect(leadStore.get('lead-1')).toBeUndefined();
      api.projects.mockRejectedValue(new Error('offline'));
      await vi.advanceTimersByTimeAsync(16_000);
      session.status = 'signedOut'; // by the person, or by a 401
      tree.render();
      const before = api.projects.mock.calls.length;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(api.projects).toHaveBeenCalledTimes(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new client project whose list fails still gets the error page with Retry', async () => {
    api.projects.mockRejectedValue(new Error('offline'));
    project.reload('new');
    await settle();
    expect(project.status).toBe('error');
  });
});

describe('answers that come in another order than they were asked for', () => {
  const answers = () => {
    const given: ((ids: string[]) => void)[] = [];
    api.projects.mockImplementation(
      () => new Promise((r) => given.push((ids) => r({ options: ids.map(option) }))),
    );
    return given;
  };

  it('an older list does not take away the new client project that was opened since', async () => {
    const given = answers();
    project.reload();
    tree.all();
    const opened = project.open('new');
    given[1]?.([PROJECT, 'new']);
    expect(await opened).toBe(true);
    await settle();
    expect(chosen()).toBe('new');
    given[0]?.([PROJECT]);
    await settle();
    expect(chosen()).toBe('new');
  });

  it('nor shows the first one while the new one is waited for', async () => {
    const given = answers();
    notFound(); // a re-check is on its way
    project.reload('new');
    tree.all();
    given[0]?.([OTHER_PROJECT]);
    await settle();
    expect(project.status).toBe('loading');
    given[1]?.([PROJECT, 'new']);
    await settle();
    expect(chosen()).toBe('new');
  });

  it('the re-check after a 404 answers before the read a save asked for: the new name still comes', async () => {
    const given: ((name: string) => void)[] = [];
    api.projects.mockImplementation(
      () =>
        new Promise((r) => given.push((name) => r({ options: [{ ...option(PROJECT), name }] }))),
    );
    project.reload(); // the client project was renamed
    tree.all();
    notFound();
    given[1]?.('Palm Gym');
    await settle();
    given[0]?.('Palm Gym');
    await settle();
    expect(project.status === 'ready' && project.project?.name).toBe('Palm Gym');
  });

  it('a newer list without the tapped client project wins: it is not opened', async () => {
    const given = answers();
    const opened = project.open('new');
    project.reload();
    tree.all();
    given[1]?.([PROJECT]);
    await settle();
    given[0]?.([PROJECT, 'new']);
    expect(await opened).toBe(false);
    await settle();
    expect(chosen()).toBe(PROJECT);
  });

  it('a tap of the person who signed out chooses nothing for the next one', async () => {
    const given = answers();
    const opened = project.open('new');
    session.status = 'signedOut';
    tree.render();
    session.status = 'signedIn';
    tree.render();
    given[0]?.([PROJECT, 'new']);
    expect(await opened).toBe(false);
    await settle();
    expect(project.status).toBe('loading');
    given[1]?.([OTHER_PROJECT]);
    await settle();
    expect(chosen()).toBe(OTHER_PROJECT);
  });
});
