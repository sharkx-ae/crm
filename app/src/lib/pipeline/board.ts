import type { LeadStatus } from '../../contracts/common.ts';
import type { BoardCard, BoardResponse } from '../../contracts/pipeline.ts';
import { cleanDay, parseDay } from '../reports/query.ts';

// The board as the phone shows it, one stage at a time (M14 S2), and a move that is drawn before the api answers (S3).
export type Board = BoardResponse;
export type BoardFilters = {
  from: string | null;
  to: string | null;
  source: BoardCard['source'] | null;
  status: LeadStatus | null;
};
export const NO_BOARD_FILTERS: BoardFilters = { from: null, to: null, source: null, status: null };

/** The dates count as one filter: they are one choice, "Received". */
export const boardFilterCount = (f: BoardFilters): number =>
  (f.from || f.to ? 1 : 0) + (f.source ? 1 : 0) + (f.status ? 1 : 0);

export const boardTotal = (board: Board): number =>
  board.columns.reduce((sum, c) => sum + c.total, 0);

/** The stage on screen: the chosen one while it exists, else the first with leads, else the first. */
export function openingStage(board: Board, chosen: string | null): string | null {
  if (chosen && board.columns.some((c) => c.stage.id === chosen)) return chosen;
  return (board.columns.find((c) => c.total > 0) ?? board.columns[0])?.stage.id ?? null;
}

/** The stage `step` places along the pipeline, or null at either end. */
export function neighbourStage(board: Board, stageId: string | null, step: -1 | 1): string | null {
  const at = board.columns.findIndex((c) => c.stage.id === stageId);
  return at < 0 ? null : (board.columns[at + step]?.stage.id ?? null);
}

/** What a sideways drag of the list means. Towards the start edge shows the next stage; right to left it is mirrored. */
export function swipeStep(dx: number, vx: number, rtl: boolean): -1 | 0 | 1 {
  if (Math.abs(dx) < 60 && Math.abs(vx) < 0.5) return 0;
  return dx < 0 !== rtl ? 1 : -1;
}

/** Where a lead is on the board, or null when its card is not among those sent. */
export function findCard(board: Board | null, leadId: string) {
  for (const column of board?.columns ?? []) {
    const index = column.cards.findIndex((c) => c.id === leadId);
    const card = column.cards[index];
    if (card) return { stage: column.stage, index, card };
  }
  return null;
}

/** Why something failed. `leadId`: the lead that was not moved, or null when the board could not be refreshed. */
export type BoardNotice = { text: string; leadId: string | null };

/** What the lead's own screen says: only about that lead, never about another one or about the board behind it. */
export const leadNotice = (notice: BoardNotice | null, leadId: string): string | null =>
  notice?.leadId === leadId ? notice.text : null;

export type Move = { leadId: string; from: string; to: string; index: number };

/** The lead leaves its stage and is on top of the new one, as the web lists it; both totals follow. */
export function moveCard(
  board: Board,
  leadId: string,
  to: string,
): { board: Board; move: Move } | null {
  const found = findCard(board, leadId);
  if (!found || found.stage.id === to || !board.columns.some((c) => c.stage.id === to)) return null;
  const from = found.stage.id;
  return {
    board: shift(board, found.card, from, to, 0),
    move: { leadId, from, to, index: found.index },
  };
}

/** The move failed: the card is back in its place. Moves made since then stay as they are. */
export function undoMove(board: Board, move: Move): Board {
  const found = findCard(board, move.leadId);
  if (!found || found.stage.id !== move.to || move.from === move.to) return board;
  return shift(board, found.card, move.to, move.from, move.index);
}

const shift = (board: Board, card: BoardCard, from: string, to: string, index: number): Board => ({
  columns: board.columns.map((c) => {
    if (c.stage.id === from)
      return { ...c, total: c.total - 1, cards: c.cards.filter((x) => x.id !== card.id) };
    if (c.stage.id === to)
      return { ...c, total: c.total + 1, cards: c.cards.toSpliced(index, 0, card) };
    return c;
  }),
});

export type BoardDates = { from: string | null; to: string | null };

/** The two typed days, either of them optional, or why they cannot be used. */
export function readDates(from: string, to: string): BoardDates | 'format' | 'order' {
  const [a, b] = [cleanDay(from), cleanDay(to)];
  if ((a && parseDay(a) === null) || (b && parseDay(b) === null)) return 'format';
  if (a && b && a > b) return 'order';
  return { from: a || null, to: b || null };
}
