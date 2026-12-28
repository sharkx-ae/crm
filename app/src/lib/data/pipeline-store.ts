import { useSyncExternalStore } from 'react';
import {
  type Board,
  type BoardFilters,
  type Move,
  moveCard,
  NO_BOARD_FILTERS,
  openingStage,
  undoMove,
} from '../pipeline/board.ts';
import { isTakenAway } from './refresh-failure.ts';

// The board, shared by the Pipeline screen, its filter and "Move to" sheets and a lead opened from it (M14). In memory
// only; emptied when the client project changes and at sign-out (project-context.tsx).
//
// A move is drawn before the api answers, so an answer asked for before or during a move may be older than what is on
// screen: it is dropped, and the board is asked for again when the last move has ended.
export type PipelineState = {
  /** The client project and the filters the board belongs to. */
  key: string;
  status: 'loading' | 'ready' | 'error';
  board: Board | null;
  error: unknown;
  /** The stage on screen. */
  stageId: string | null;
  filters: BoardFilters;
  /** Why the last move or refresh failed. */
  notice: string | null;
  /** Moves when the board must be asked for again. */
  reloads: number;
};
export type Started = Move & { key: string; life: number };
type Load = { key: string; n: number; epoch: number };

const EMPTY: PipelineState = {
  key: '',
  status: 'loading',
  board: null,
  error: null,
  stageId: null,
  filters: NO_BOARD_FILTERS,
  notice: null,
  reloads: 0,
};
type Listener = () => void;
const listeners = new Set<Listener>();
let state = EMPTY;
let latest = 0; // the newest load
let epoch = 0; // moves when a move starts and when it ends
let pending = 0; // moves without an answer yet
let stale = false; // an answer was dropped, so one more load is due
let life = 0; // moves at clear(): a late answer of the old client project changes nothing

const set = (patch: Partial<PipelineState>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const lands = (load: Load): boolean => {
  if (load.key !== state.key || load.n !== latest) return false;
  if (pending === 0 && load.epoch === epoch) return true;
  if (pending > 0) stale = true;
  else set({ reloads: state.reloads + 1 });
  return false;
};

export const pipelineStore = {
  get: () => state,
  busy: () => pending > 0,
  /** Another client project or other filters: start from nothing, on the same stage when it still exists. */
  open(key: string) {
    if (key !== state.key) set({ key, status: 'loading', board: null, error: null, notice: null });
  },
  begin(): Load {
    latest += 1;
    return { key: state.key, n: latest, epoch };
  },
  loaded(load: Load, board: Board) {
    if (lands(load))
      set({ status: 'ready', board, error: null, stageId: openingStage(board, state.stageId) });
  },
  /** A failed refresh keeps the board that is on screen and says so, unless it is not for this person any more (M23-21). */
  failed(load: Load, error: unknown, notice: string) {
    if (!lands(load)) return;
    if (state.board && !isTakenAway(error)) set({ notice });
    else set({ status: 'error', board: null, notice: null, error });
  },
  retry: () => set({ status: 'loading', error: null, notice: null, reloads: state.reloads + 1 }),
  show: (stageId: string) => set({ stageId }),
  setFilters: (filters: BoardFilters) => set({ filters }),
  setNotice: (notice: string | null) => set({ notice }),

  /** Draw the move. Null when there is nothing to move. */
  startMove(leadId: string, to: string): Started | null {
    const next = state.board && moveCard(state.board, leadId, to);
    if (!next) return null;
    epoch += 1;
    pending += 1;
    set({ board: next.board, notice: null });
    return { ...next.move, key: state.key, life };
  },
  /** False once the board was emptied (sign-out, another client project): a late answer changes nothing. */
  current: (started: Started) => started.life === life,
  /** The api answered. `failure`: put the card back and say why; `reload`: what is on screen may be out of date. */
  endMove(started: Started, failure?: { notice: string; reload: boolean }) {
    if (!pipelineStore.current(started)) return;
    epoch += 1;
    pending -= 1;
    const patch: Partial<PipelineState> = {};
    if (failure) {
      patch.notice = failure.notice;
      if (state.board && started.key === state.key) patch.board = undoMove(state.board, started);
    }
    if (failure?.reload) stale = true;
    if (stale && pending === 0) {
      stale = false;
      patch.reloads = state.reloads + 1;
    }
    set(patch);
  },
  clear() {
    life += 1;
    latest += 1;
    pending = 0;
    stale = false;
    set({ ...EMPTY, reloads: state.reloads + 1 });
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const usePipeline = () => useSyncExternalStore(pipelineStore.subscribe, pipelineStore.get);
