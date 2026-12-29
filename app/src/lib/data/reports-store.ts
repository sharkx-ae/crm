import { useSyncExternalStore } from 'react';
import type { ReportsBreakdown } from '../../contracts/reports.ts';
import { type DimKey, type DimSort, NO_SORT } from '../reports/dimensions.ts';
import { DEFAULT_CHOICE, type RangeChoice, type ReportsChoice } from '../reports/query.ts';

// What the person chose on Reports, shared between the screen and its sheets (filters, custom dates, sort), which are
// separate routes. In memory only (M0 decision 5): it is emptied at sign-out and when the client project changes, and
// it holds choices and the campaign names of the last answer, never a lead. `campaigns` is the list the filter sheet
// searches; it comes from the last answer of the api.
type Listener = () => void;
type State = {
  projectId: string | null;
  choice: ReportsChoice;
  dim: DimKey;
  sort: DimSort;
  campaigns: readonly string[];
  /** The days of the last answer, to start the custom dates from. */
  last: { from: string; to: string } | null;
  /** The last answer itself: the Export sheet writes the file from it, without asking again. Counts and names, no lead. */
  answer: ReportsBreakdown | null;
  /** What the answer was asked for (`reportKey`). It is the file only while this is still what is chosen. */
  answerKey: string | null;
};

/** What one answer is for: the client project and the choices (range and filters). The screen loads by it too. */
export const reportKey = (projectId: string, choice: ReportsChoice): string =>
  JSON.stringify([projectId, choice]);

const EMPTY: State = {
  projectId: null,
  choice: DEFAULT_CHOICE,
  dim: 'source',
  sort: NO_SORT,
  campaigns: [],
  last: null,
  answer: null,
  answerKey: null,
};
let state: State = EMPTY;
// Moves on at every `clear()` (sign-out, change of client project). An answer asked for before it is never kept: the
// next person may open the same project and period, and an earlier person's answer can hold more than they may see.
let generation = 0;
const listeners = new Set<Listener>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};

export const reportsStore = {
  get: () => state,
  /** Opening Reports for another client project starts from the defaults. */
  enter(projectId: string) {
    if (state.projectId !== projectId) {
      generation += 1;
      set({ ...EMPTY, projectId });
    }
  },
  setRange: (range: RangeChoice) => set({ choice: { ...state.choice, range } }),
  setFilters: (filters: Pick<ReportsChoice, 'source' | 'status' | 'campaign'>) =>
    set({ choice: { ...state.choice, ...filters } }),
  clearFilters: () =>
    set({ choice: { ...state.choice, source: null, status: null, campaign: null } }),
  setDim: (dim: DimKey) => set({ dim }),
  setSort: (sort: DimSort) => set({ sort }),
  /**
   * From an answer: the campaign list for the filter sheet, the days it covered and the answer itself. An answer is kept
   * only when it is for what is chosen right now (same client project, same range and filters). A slow answer of
   * another project, of an older period, or one that arrives after sign-out, is dropped (M23-02, M23-16).
   */
  learn(key: string, answer: ReportsBreakdown, asked: number) {
    if (asked !== generation) return;
    if (!state.projectId || key !== reportKey(state.projectId, state.choice)) return;
    set({
      campaigns: answer.campaigns,
      last: { from: answer.from, to: answer.to },
      answer,
      answerKey: key,
    });
  },
  /** The answer a file may be written from: the one for this project and for what is chosen now, else null. */
  exportable(projectId: string): ReportsBreakdown | null {
    if (state.projectId !== projectId || !state.answer) return null;
    return state.answerKey === reportKey(projectId, state.choice) ? state.answer : null;
  },
  clear() {
    generation += 1;
    set(EMPTY);
  },
  /** Taken when an answer is asked for, and given back to `learn`. */
  generation: () => generation,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useReportsStore = () => useSyncExternalStore(reportsStore.subscribe, reportsStore.get);
