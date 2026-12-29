import { describe, expect, it } from 'vitest';
import {
  type Board,
  boardFilterCount,
  boardTotal,
  findCard,
  leadNotice,
  moveCard,
  NO_BOARD_FILTERS,
  neighbourStage,
  openingStage,
  readDates,
  swipeStep,
  undoMove,
} from './board.ts';

const card = (id: string): Board['columns'][number]['cards'][number] => ({
  id,
  name: id,
  campaign: null,
  source: 'meta',
  createdAt: '2026-12-26T10:00:00.000Z',
  status: 'new',
  ownerName: null,
});
const column = (id: string, total: number, cards: string[]) => ({
  stage: { id, name: id.toUpperCase(), position: 1 },
  total,
  cards: cards.map(card),
});
const board: Board = {
  columns: [
    column('new', 0, []),
    column('contacted', 60, ['a', 'b', 'c']),
    column('won', 1, ['d']),
  ],
};
const shape = (b: Board) =>
  b.columns.map((c) => [c.stage.id, c.total, c.cards.map((x) => x.id).join('')]);

describe('the stage on screen', () => {
  it('opens on the first stage that has leads, and on the first one of an empty board', () => {
    expect(openingStage(board, null)).toBe('contacted');
    expect(openingStage({ columns: [column('x', 0, []), column('y', 0, [])] }, null)).toBe('x');
    expect(openingStage({ columns: [] }, null)).toBeNull();
  });
  it('keeps the chosen stage, even an empty one, until it no longer exists', () => {
    expect(openingStage(board, 'new')).toBe('new');
    expect(openingStage(board, 'deleted')).toBe('contacted');
  });
  it('steps along the pipeline and stops at both ends', () => {
    expect(neighbourStage(board, 'contacted', 1)).toBe('won');
    expect(neighbourStage(board, 'won', 1)).toBeNull();
    expect(neighbourStage(board, 'new', -1)).toBeNull();
    expect(neighbourStage(board, null, 1)).toBeNull();
  });
  it('a short, slow drag is no swipe; the direction is mirrored from right to left', () => {
    expect(swipeStep(-20, -0.1, false)).toBe(0);
    expect(swipeStep(-80, -0.1, false)).toBe(1);
    expect(swipeStep(30, 0.9, false)).toBe(-1);
    expect(swipeStep(-80, -0.1, true)).toBe(-1);
    expect(swipeStep(80, 0.1, true)).toBe(1);
  });
});

describe('moving a lead', () => {
  it('leaves its stage, is on top of the new one, and both totals follow', () => {
    const next = moveCard(board, 'b', 'won');
    expect(next && shape(next.board)).toEqual([
      ['new', 0, ''],
      ['contacted', 59, 'ac'],
      ['won', 2, 'bd'],
    ]);
    expect(next && boardTotal(next.board)).toBe(boardTotal(board));
    expect(findCard(next?.board ?? null, 'b')?.stage.id).toBe('won');
  });
  it('a failed move puts the card back in its place, with both totals', () => {
    const next = moveCard(board, 'b', 'won');
    expect(next && undoMove(next.board, next.move)).toEqual(board);
  });
  it('a failed move does not take back a later one', () => {
    const one = moveCard(board, 'b', 'won');
    const two = one && moveCard(one.board, 'a', 'new');
    expect(one && two && shape(undoMove(two.board, one.move))).toEqual([
      ['new', 1, 'a'],
      ['contacted', 59, 'cb'],
      ['won', 1, 'd'],
    ]);
  });
  it('the same stage, an unknown stage or an unknown lead moves nothing', () => {
    expect(moveCard(board, 'b', 'contacted')).toBeNull();
    expect(moveCard(board, 'b', 'nowhere')).toBeNull();
    expect(moveCard(board, 'zz', 'won')).toBeNull();
  });
});

it('R-P4: a lead says only why it was not moved itself', () => {
  expect(leadNotice({ text: 'Not moved', leadId: 'a' }, 'a')).toBe('Not moved');
  expect(leadNotice({ text: 'Not moved', leadId: 'a' }, 'b')).toBeNull();
  expect(leadNotice({ text: 'No refresh', leadId: null }, 'a')).toBeNull();
  expect(leadNotice(null, 'a')).toBeNull();
});

describe('filters', () => {
  it('counts the two dates as one', () => {
    expect(boardFilterCount(NO_BOARD_FILTERS)).toBe(0);
    expect(
      boardFilterCount({ from: '2026-12-01', to: '2026-12-26', source: 'meta', status: 'sql' }),
    ).toBe(3);
  });
  it('reads typed days; either may be left empty', () => {
    expect(readDates('2026.12.01', '2026 12 26')).toEqual({ from: '2026-12-01', to: '2026-12-26' });
    expect(readDates('', '2026-12-26')).toEqual({ from: null, to: '2026-12-26' });
    expect(readDates('', '')).toEqual({ from: null, to: null });
  });
  it('refuses a day that does not exist and a first day after the second', () => {
    expect(readDates('2026-02-30', '')).toBe('format');
    expect(readDates('1 Dec', '')).toBe('format');
    expect(readDates('2026-12-27', '2026-12-26')).toBe('order');
  });
});
