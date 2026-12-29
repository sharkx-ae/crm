import { useSyncExternalStore } from 'react';
import {
  type Board,
  type BoardFilters,
  type BoardNotice,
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
  notice: BoardNotice | null;
  /** Moves when the board must be asked for again. */
  reloads: number;
};
export type Started = Move & {
  key: string;
  life: number;
  /** Settles when the api has answered. */
  answer: Promise<unknown> | null;
};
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
let moving: Started[] = []; // moves without an answer yet, oldest first
// The same, but not emptied by clear(): the api may still carry one out after a change of client project and back.
let unanswered: Started[] = [];
let stale = false; // an answer was dropped, so one more load is due
let life = 0; // moves at clear(): a late answer of the old client project changes nothing

const set = (patch: Partial<PipelineState>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const lands = (load: Load): boolean => {
  if (load.key !== state.key || load.n !== latest) return false;
  if (moving.length === 0 && load.epoch === epoch) return true;
  if (moving.length > 0) stale = true;
  else set({ reloads: state.reloads + 1 });
  return false;
};

/** The board of this client project only. Another one's is on its way out: not even one frame of it may be drawn. */
export const boardOf = (s: PipelineState, projectId: string): PipelineState =>
  s.key === '' || s.key.split('|')[0] === projectId
    ? s
    : { ...s, status: 'loading', board: null, error: null, notice: null };

export const pipelineStore = {
  get: () => state,
  /** Ask for the board once the last move has ended. False when no move is on its way: ask now. */
  reloadAfterMoves(): boolean {
    if (moving.length > 0) stale = true;
    return moving.length > 0;
  },
  /** Another client project or other filters: start from nothing, on the same stage when it still exists. */
  open(key: string) {
    if (key !== state.key) set({ key, status: 'loading', board: null, error: null, notice: null });
  },
  begin(): Load {
    latest += 1;
    return { key: state.key, n: latest, epoch };
  },
  loaded(load: Load, board: Board) {
    if (!lands(load)) return;
    set({
      status: 'ready',
      board,
      error: null,
      stageId: openingStage(board, state.stageId),
      // Refreshed after all; why a lead was not moved stays until the next move or refresh.
      notice: state.notice?.leadId ? state.notice : null,
    });
  },
  /** A failed refresh keeps the board that is on screen and says so, unless it is not for this person any more (M23-21). */
  failed(load: Load, error: unknown, notice: string) {
    if (!lands(load)) return;
    if (state.board && !isTakenAway(error))
      set({
        status: 'ready',
        notice: state.notice?.leadId ? state.notice : { text: notice, leadId: null },
      });
    else set({ status: 'error', board: null, notice: null, error });
  },
  retry: () => set({ status: 'loading', error: null, notice: null, reloads: state.reloads + 1 }),
  show: (stageId: string) => set({ stageId }),
  setFilters: (filters: BoardFilters) => set({ filters }),
  clearNotice: () => set({ notice: null }),

  /** Draw the move. Null when there is nothing to move. */
  startMove(leadId: string, to: string): Started | null {
    const next = state.board && moveCard(state.board, leadId, to);
    if (!next) return null;
    epoch += 1;
    const started = { ...next.move, key: state.key, life, answer: null };
    moving.push(started);
    unanswered.push(started);
    set({ board: next.board, notice: null });
    return started;
  },
  /** The move before this one, of the same lead, that still waits for its answer. */
  earlier: (started: Started): Started | undefined =>
    unanswered.slice(0, unanswered.indexOf(started)).findLast((m) => m.leadId === started.leadId),
  /** False once the board was emptied (sign-out, another client project): a late answer changes nothing. */
  current: (started: Started) => started.life === life,
  /**
   * The api answered. `failed` says why it did not work: the card goes back and the board is asked for again, because it
   * may be out of date (moved by someone else, or an answer that was lost). When the lead was moved once more meanwhile,
   * that later move decides where the card is; if it fails too, the card goes back to where this one started.
   */
  endMove(started: Started, failed?: string) {
    unanswered = unanswered.filter((m) => m !== started);
    const at = moving.indexOf(started);
    if (at < 0) return;
    epoch += 1;
    moving.splice(at, 1);
    const patch: Partial<PipelineState> = {};
    if (failed !== undefined) {
      stale = true;
      const later = moving.slice(at).find((m) => m.leadId === started.leadId);
      if (later) {
        later.from = started.from;
        later.index = started.index;
      } else {
        patch.notice = { text: failed, leadId: started.leadId };
        if (state.board && started.key === state.key) patch.board = undoMove(state.board, started);
      }
    }
    if (stale && moving.length === 0) {
      stale = false;
      patch.reloads = state.reloads + 1;
    }
    set(patch);
  },
  clear() {
    life += 1;
    latest += 1;
    moving = [];
    stale = false;
    set({ ...EMPTY, reloads: state.reloads + 1 });
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const usePipeline = () => useSyncExternalStore(pipelineStore.subscribe, pipelineStore.get);
