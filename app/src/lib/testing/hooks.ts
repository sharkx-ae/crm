// A small stand-in for React's hooks, for tests only: the app has no component renderer, and a rule that lives in a hook
// must still be able to fail a test. Use it with
//   vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
// and run the hook with `mount`. It renders again after a changed state and runs effects after each render.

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

function useReducer(
  reduce: (s: unknown, a: unknown) => unknown,
  start: unknown,
  init?: (start: unknown) => unknown,
) {
  const me = current;
  const s = slot(() => ({ value: init ? init(start) : start }));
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

export type El = { type: unknown; key?: unknown; props: Record<string, unknown> };
type Part = Mounted & { type: unknown; seen: boolean };
type Component = (props: unknown) => unknown;

const isEl = (node: unknown): node is El =>
  typeof node === 'object' && node !== null && 'type' in node && 'props' in node;
/** The function behind a component, also one wrapped in memo or forwardRef. */
const componentOf = (type: unknown): Component | null => {
  if (typeof type === 'function') return type as Component;
  if (typeof type !== 'object' || type === null) return null;
  if ('render' in type)
    return (props) => (type.render as (p: unknown, r: null) => unknown)(props, null);
  return 'type' in type ? componentOf(type.type) : null;
};

/**
 * Draws what `make` returns, with every component in it, and draws again at each changed state. A component keeps its
 * state as long as it stays in the same place with the same key, as in React.
 */
export function draw(make: () => unknown) {
  const parts = new Map<string, Part>();
  let els: El[] = [];
  let words: string[] = [];
  let effects: (() => void)[] = [];
  let drawing = false;
  let due = false;
  let gone = false;

  const end = (part: Part) => {
    for (const s of part.slots) if (typeof s.cleanup === 'function') s.cleanup();
  };
  const walk = (node: unknown, at: string): void => {
    if (typeof node === 'string' || typeof node === 'number') {
      words.push(String(node));
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((n, i) => {
        walk(n, `${at}/${isEl(n) && n.key != null ? `k${n.key}` : i}`);
      });
      return;
    }
    if (!isEl(node)) return;
    els.push(node);
    const type = node.type as { _currentValue?: unknown };
    if (typeof type === 'object' && type !== null && '_currentValue' in type) {
      const before = type._currentValue;
      type._currentValue = node.props.value;
      walk(node.props.children, `${at}/c`);
      type._currentValue = before;
      return;
    }
    const component = componentOf(type);
    if (!component) {
      walk(node.props.children, `${at}/c${node.key ?? ''}`);
      return;
    }
    const id = `${at}<${node.key ?? ''}>`;
    let part = parts.get(id);
    if (part && part.type !== type) {
      end(part);
      part = undefined;
    }
    part ??= { slots: [], at: 0, effects: [], again, type, seen: true };
    parts.set(id, part);
    part.seen = true;
    const before = current;
    current = part;
    part.at = 0;
    let result: unknown;
    try {
      result = component(node.props);
    } finally {
      current = before;
    }
    walk(result, id);
    effects.push(...part.effects.splice(0)); // the inner ones first
  };
  // As in React, changes made in one go are drawn together a moment later; whoever looks at the screen sees them drawn.
  function again() {
    due = true;
    queueMicrotask(flush);
  }
  function flush() {
    if (gone || drawing || !due) return;
    drawing = true;
    try {
      for (let i = 0; due; i++) {
        if (i > 50) throw new Error('renders for ever');
        due = false;
        els = [];
        words = [];
        effects = [];
        for (const part of parts.values()) part.seen = false;
        walk(make(), '');
        for (const [id, part] of parts) {
          if (part.seen) continue;
          parts.delete(id);
          end(part);
        }
        for (const effect of effects) effect();
      }
    } finally {
      drawing = false;
    }
  }
  const render = () => {
    due = true;
    flush();
  };
  render();
  return {
    /** Every element on screen, outer before inner. */
    all: () => {
      flush();
      return els;
    },
    /** Every text on screen, in order. */
    words: () => {
      flush();
      return words;
    },
    render,
    unmount: () => {
      gone = true;
      for (const part of parts.values()) end(part);
    },
  };
}

/** Runs one hook, or one component without what is in it. `now()` is what the latest render returned. */
export function mount<T>(render: () => T) {
  let result: T;
  const host = () => {
    result = render();
    return null;
  };
  const tree = draw(() => ({ type: host, props: {} }));
  const now = (): T => {
    tree.all();
    return result;
  };
  return { now, render: tree.render, unmount: tree.unmount };
}

/** Every element of what a component returned, with the components in it opened too. */
export const elements = (node: unknown): El[] => draw(() => node).all();
