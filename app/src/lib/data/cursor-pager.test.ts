import { describe, expect, it } from 'vitest';
import { isStale } from '../api/error.ts';
import { createCursorPager } from './cursor-pager.ts';

type Row = { id: string };
const page = (ids: string[], next: string | null) => ({
  rows: ids.map((id) => ({ id })),
  nextCursor: next,
  extra: null,
});

describe('createCursorPager (M23-05)', () => {
  it('asks for page 2 with the cursor of page 1 of the same list', async () => {
    const pager = createCursorPager();
    const asked: (string | undefined)[] = [];
    const load = async (cursor: string | undefined) => {
      asked.push(cursor);
      return cursor ? page(['c'], null) : page(['a', 'b'], 'cursor-1');
    };
    const first = await pager.fetch<Row, null>('all', 1, load);
    expect(first.total).toBe(3); // two rows and a next page
    const second = await pager.fetch<Row, null>('all', 2, load);
    expect(second.total).toBe(3);
    expect(asked).toEqual([undefined, 'cursor-1']);
  });

  it('a slow answer of the list the person left does not change where the list on screen goes on', async () => {
    const pager = createCursorPager();
    let releaseAll: (() => void) | undefined;
    const slowAll = (cursor: string | undefined) =>
      new Promise<ReturnType<typeof page>>((resolve) => {
        releaseAll = () => resolve(page(['all-1'], 'ALL-CURSOR'));
        void cursor;
      });
    const allPage1 = pager.fetch<Row, null>('all', 1, slowAll); // All is slow ...
    await pager.fetch<Row, null>('unread', 1, async () => page(['u-1'], 'UNREAD-CURSOR')); // ... Unread answers first
    releaseAll?.();
    await allPage1; // the late answer of All arrives

    const asked: (string | undefined)[] = [];
    await pager.fetch<Row, null>('unread', 2, async (cursor) => {
      asked.push(cursor);
      return page([], null);
    });
    expect(asked).toEqual(['UNREAD-CURSOR']); // never ALL-CURSOR
  });

  it('starting a list again begins from the first page, and forgets its old cursors', async () => {
    const pager = createCursorPager();
    await pager.fetch<Row, null>('all', 1, async () => page(['a'], 'old'));
    const asked: (string | undefined)[] = [];
    await pager.fetch<Row, null>('all', 1, async (cursor) => {
      asked.push(cursor);
      return page(['a'], 'new');
    });
    expect(asked).toEqual([undefined]);
    const next: (string | undefined)[] = [];
    await pager.fetch<Row, null>('all', 2, async (cursor) => {
      next.push(cursor);
      return page([], null);
    });
    expect(next).toEqual(['new']);
  });

  it('a refresh that fails with several pages loaded keeps the place where the list goes on', async () => {
    const pager = createCursorPager();
    await pager.fetch<Row, null>('all', 1, async () => page(['a'], 'c-1'));
    await pager.fetch<Row, null>('all', 2, async () => page(['b'], 'c-2'));
    const offline = new Error('offline');
    await expect(pager.fetch('all', 1, () => Promise.reject(offline))).rejects.toBe(offline);
    const asked: (string | undefined)[] = [];
    const third = await pager.fetch<Row, null>('all', 3, async (cursor) => {
      asked.push(cursor);
      return page(['c'], null);
    });
    expect(asked).toEqual(['c-2']); // not undefined: that is page 1 again
    expect(third.more).toBe(false);
  });

  it('a next page asked for before a refresh and answered after it is dropped, also when it failed', async () => {
    for (const outcome of ['answers', 'fails'] as const) {
      const pager = createCursorPager();
      await pager.fetch<Row, null>('all', 1, async () => page(['a'], 'old'));
      let settle: (() => void) | undefined;
      const late = pager.fetch<Row, null>(
        'all',
        2,
        () =>
          new Promise((resolve, reject) => {
            settle = () =>
              outcome === 'answers' ? resolve(page(['b'], 'old-2')) : reject(new Error('x'));
          }),
      );
      await pager.fetch<Row, null>('all', 1, async () => page(['z'], 'new'));
      settle?.();
      expect(isStale(await late.catch((e: unknown) => e)), outcome).toBe(true);
      const asked: (string | undefined)[] = [];
      await pager.fetch<Row, null>('all', 2, async (cursor) => {
        asked.push(cursor);
        return page([], null);
      });
      expect(asked).toEqual(['new']);
    }
  });

  it('late first pages of lists that were left never push out the list on screen', async () => {
    const pager = createCursorPager();
    const release: (() => void)[] = [];
    const late = ['l1', 'l2', 'l3', 'l4'].map((key) =>
      pager.fetch<Row, null>(
        key,
        1,
        () => new Promise((resolve) => release.push(() => resolve(page([key], key)))),
      ),
    );
    await pager.fetch<Row, null>('shown', 1, async () => page(['a'], 'shown-1'));
    for (const r of release) r();
    await Promise.all(late);
    const asked: (string | undefined)[] = [];
    await pager.fetch<Row, null>('shown', 2, async (cursor) => {
      asked.push(cursor);
      return page([], null);
    });
    expect(asked).toEqual(['shown-1']);
  });
});

// The hook cannot be rendered in these tests: check it hands its cursors to the pager and keeps none of its own.
describe('useCursorList', () => {
  it('uses the pager, and no cursors of its own that every list would share', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/lib/data/use-cursor-list.ts', 'utf8');
    expect(src).toContain('createCursorPager');
    expect(src).not.toMatch(/useRef<\(string \| undefined\)\[\]>/);
    expect(src).not.toContain('cursors.current');
  });
});
