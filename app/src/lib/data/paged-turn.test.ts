import { beforeEach, expect, it, vi } from 'vitest';
import { mount } from '../testing/hooks.ts';
import { usePagedList } from './use-paged-list.ts';

// A list paged by number while its rows change under it (M15 S2): nobody twice, nobody missing.
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('../nav/use-still-open.ts', () => {
  const open = () => true;
  return { useStillOpen: () => open };
});
vi.mock('../../components/ui/toast.tsx', () => {
  const toast = () => undefined;
  return { useToast: () => toast };
});

const SIZE = 3;
const settle = () => new Promise((r) => setTimeout(r, 0));
let people: string[] = [];
let hold: ((page: number) => Promise<void>) | null = null;
const load = vi.fn(async (page: number) => {
  const rows = people.slice((page - 1) * SIZE, page * SIZE).map((id) => ({ id }));
  const total = people.length;
  await hold?.(page);
  return { rows, total, extra: null };
});
const ids = (s: ReturnType<typeof open>) =>
  s
    .now()
    .state.rows.map((r) => r.id)
    .join('');
const open = () => mount(() => usePagedList<{ id: string }, null>('k', load));
const next = async (s: ReturnType<typeof open>) => {
  s.now().loadMore();
  await settle();
};
beforeEach(() => {
  people = [...'abcdefghij'];
  hold = null;
  load.mockClear();
});

it('a next page asked for before a refresh does not land after it and leave a page out', async () => {
  const s = open();
  await settle();
  await next(s);
  let answer = () => {};
  hold = (page) => (page === 3 ? new Promise<void>((r) => (answer = r)) : Promise.resolve());
  s.now().loadMore();
  await s.now().refresh();
  answer();
  await settle();
  expect(ids(s)).toBe('abc');
  hold = null;
  for (let i = 0; i < 4; i++) await next(s);
  expect(ids(s)).toBe('abcdefghij');
});

it('an older first page does not bring back who was deleted since', async () => {
  const s = open();
  await settle();
  let answer = () => {};
  hold = () => new Promise<void>((r) => (answer = r));
  const older = s.now().refresh();
  people = people.filter((p) => p !== 'a');
  hold = null;
  await s.now().refresh();
  expect(ids(s)).toBe('bcd');
  answer();
  await older;
  expect(ids(s)).toBe('bcd');
});

it('someone deleted elsewhere while scrolling: the person who moved up a page is still shown', async () => {
  const s = open();
  await settle();
  people = people.filter((p) => p !== 'b');
  for (let i = 0; i < 5; i++) await next(s);
  expect(ids(s)).toBe('abcdefghij'); // b was on screen already; d moved up onto page 1
  expect(load.mock.calls.map(([page]) => page)).toEqual([1, 2, 1, 3]);
});

it('someone added while scrolling: nobody twice', async () => {
  const s = open();
  await settle();
  people = ['z', ...people];
  for (let i = 0; i < 5; i++) await next(s);
  expect(ids(s)).toBe('abcdefghij');
});

it('someone deleted is still among the rows: the last person is asked for all the same', async () => {
  people = [...'abcdefgh'];
  const s = open();
  await settle();
  people = people.filter((p) => p !== 'b');
  await next(s);
  expect(ids(s)).toBe('abcdefg'); // 7 rows and a total of 7, but b is one of them
  for (let i = 0; i < 4; i++) await next(s);
  expect(ids(s)).toBe('abcdefgh');
  const asked = load.mock.calls.length;
  await next(s);
  expect(load).toHaveBeenCalledTimes(asked); // and then it stops
});

it('someone deleted who was not loaded yet: one empty page, and it stops', async () => {
  people = [...'abcdefgh'];
  const s = open();
  await settle();
  people = people.filter((p) => p !== 'h');
  for (let i = 0; i < 4; i++) await next(s);
  expect(ids(s)).toBe('abcdefg');
  const asked = load.mock.calls.length;
  for (let i = 0; i < 3; i++) await next(s);
  expect(load).toHaveBeenCalledTimes(asked);
});

it('after a refresh the deleted ones are no longer counted: nothing is asked for past the end', async () => {
  people = [...'abcdef'];
  const s = open();
  await settle();
  people = people.filter((p) => p !== 'b');
  await next(s);
  await s.now().refresh();
  await next(s);
  expect(ids(s)).toBe('acdef');
  const asked = load.mock.calls.length;
  await next(s);
  expect(load).toHaveBeenCalledTimes(asked);
});
