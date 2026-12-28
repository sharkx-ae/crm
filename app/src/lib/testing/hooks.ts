// A small stand-in for React's hooks, for tests only: the app has no component renderer, and a rule that lives in a hook
// must still be able to fail a test. Use it with
//   vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
// and run the hook with `mount`. It renders again at every changed state and runs effects after each render.

type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: unknown };
type Mounted = { slots: Slot[]; at: number; effects: (() => void)[]; again: () => void };

let current: Mounted | null = null;

const slot = (init: () => Slot): Slot => {
  if (!current) throw new Error('a hook was called outside mount()');
  const i = current.at++;
  const found = current.slots[i] ?? init();
  current.slots[i] = found;
  return found;
};
const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
  a !== undefined && b !== undefined && a.every((x, i) => Object.is(x, b[i]));

function useReducer(reduce: (s: unknown, a: unknown) => unknown, start: unknown) {
  const me = current;
  const s = slot(() => ({ value: start }));
  const dispatch = useMemo(
    () => (action: unknown) => {
      const next = reduce(s.value, action);
      if (Object.is(next, s.value)) return;
      s.value = next;
      me?.again();
    },
    [],
  );
  return [s.value, dispatch];
}
const useState = (start: unknown) =>
  useReducer(
    (s, a) => (typeof a === 'function' ? a(s) : a),
    typeof start === 'function' && !current?.slots[current.at] ? start() : start,
  );
const useRef = (start: unknown) => slot(() => ({ value: { current: start } })).value;
function useMemo(make: () => unknown, deps?: readonly unknown[]) {
  const s = slot(() => ({}));
  if (!same(s.deps, deps)) {
    s.value = make();
    s.deps = deps;
  }
  return s.value;
}
const useCallback = (fn: unknown, deps?: readonly unknown[]) => useMemo(() => fn, deps);
function useEffect(run: () => unknown, deps?: readonly unknown[]) {
  const s = slot(() => ({}));
  if (same(s.deps, deps)) return;
  s.deps = deps;
  current?.effects.push(() => {
    if (typeof s.cleanup === 'function') s.cleanup();
    s.cleanup = run();
  });
}
const useContext = (context: { _currentValue: unknown }) => context._currentValue;
const useSyncExternalStore = (subscribe: (l: () => void) => () => void, get: () => unknown) => {
  const [, again] = useReducer((n) => (n as number) + 1, 0) as [unknown, (a: unknown) => void];
  useEffect(() => subscribe(() => again(null)), [subscribe]);
  return get();
};

/** The real module, with its hooks replaced. */
export const fakeReact = (real: object) => ({
  ...real,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
});

/** Runs `render` as a component does. `now()` is what the latest render returned. */
export function mount<T>(render: () => T) {
  let result: T;
  let rendering = false;
  let due = false;
  let gone = false;
  const me: Mounted = { slots: [], at: 0, effects: [], again: () => draw() };
  const draw = () => {
    if (gone) return;
    due = true;
    if (rendering) return;
    rendering = true;
    for (let i = 0; due; i++) {
      if (i > 50) throw new Error('renders for ever');
      due = false;
      const before = current;
      current = me;
      me.at = 0;
      try {
        result = render();
      } finally {
        current = before;
      }
      for (const effect of me.effects.splice(0)) effect();
    }
    rendering = false;
  };
  draw();
  return {
    now: () => result,
    render: draw,
    unmount: () => {
      gone = true;
      for (const s of me.slots) if (typeof s.cleanup === 'function') s.cleanup();
    },
  };
}

export type El = { type: unknown; props: Record<string, unknown> };
/** Every element of what a component returned, in order, with the components in it opened too. */
export const elements = (node: unknown): El[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as El;
  const inner =
    typeof el.type === 'function'
      ? mount(() => (el.type as (p: unknown) => unknown)(el.props)).now()
      : null;
  return [el, ...elements(inner), ...elements(el.props.children)];
};
