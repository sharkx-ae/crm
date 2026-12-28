import { useSyncExternalStore } from 'react';
import type { Stage } from '../../contracts/pipeline.ts';
import { isTakenAway } from './refresh-failure.ts';

// The pipeline stages of one client project, shared by the screen and its sheets (M17 S5). In memory only; emptied when
// the client project changes and at sign-out (store-registry.ts). A write puts its answer here at once, so the next move
// is built from the order the api has, and a list asked for before that write is dropped.
export type StageList = {
  projectId: string;
  status: 'loading' | 'ready' | 'error';
  stages: Stage[];
  error: unknown;
  /** A new order is on its way: no other move until it has answered. */
  moving: boolean;
  /** Moves at clear(), so a screen that is still open asks again. */
  life: number;
};
export type StageLoad = { projectId: string; n: number };

const EMPTY: StageList = {
  projectId: '',
  status: 'loading',
  stages: [],
  error: null,
  moving: false,
  life: 0,
};
type Listener = () => void;
const listeners = new Set<Listener>();
let state = EMPTY;
let latest = 0;
let moves = 0;

const set = (patch: Partial<StageList>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const lands = (load: StageLoad) => load.n === latest && load.projectId === state.projectId;

export const stageStore = {
  get: () => state,
  /** Start a load. Another client project starts from nothing. */
  begin(projectId: string): StageLoad {
    if (projectId !== state.projectId) set({ ...EMPTY, projectId, life: state.life });
    latest += 1;
    return { projectId, n: latest };
  },
  /** False when a newer load, a write or a clear came meanwhile. */
  loaded(load: StageLoad, stages: Stage[]): boolean {
    if (!lands(load)) return false;
    set({ status: 'ready', stages, error: null });
    return true;
  },
  /** A failed refresh keeps the list that is shown, unless it is not for this person any more (M23-21). True when the person should be told. */
  failed(load: StageLoad, error: unknown): boolean {
    if (!lands(load)) return false;
    if (state.status === 'ready' && !isTakenAway(error)) return true;
    set({ status: 'error', stages: [], error });
    return false;
  },
  retry: () => set({ status: 'loading', error: null }),
  /** The list as a write left it. A write's answer may not know the lead counts, so the larger of the two stays. */
  write(projectId: string, change: (stages: Stage[]) => Stage[]) {
    if (projectId !== state.projectId || state.status !== 'ready') return;
    latest += 1;
    const counts = new Map(state.stages.map((s) => [s.id, s.leadCount]));
    set({
      stages: change(state.stages).map((s) => ({
        ...s,
        leadCount: Math.max(s.leadCount, counts.get(s.id) ?? 0),
      })),
    });
  },
  /** Locks the moves. The returned function takes the lock off, unless a later move (another client project) holds it. */
  startMoving(): () => void {
    moves += 1;
    const mine = moves;
    set({ moving: true });
    return () => {
      if (mine === moves) set({ moving: false });
    };
  },
  clear() {
    latest += 1;
    set({ ...EMPTY, life: state.life + 1 });
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useStages = () => useSyncExternalStore(stageStore.subscribe, stageStore.get);
