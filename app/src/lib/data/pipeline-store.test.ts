import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/error.ts';
import type { Board } from '../pipeline/board.ts';
import { boardOf, pipelineStore } from './pipeline-store.ts';

const make = (first: string[], second: string[]): Board => ({
  columns: [first, second].map((ids, i) => ({
    stage: { id: `s${i}`, name: `Stage ${i}`, position: i + 1 },
    total: ids.length,
    cards: ids.map((id) => ({
      id,
      name: null,
      campaign: null,
      source: 'meta' as const,
      createdAt: '2026-12-26T10:00:00.000Z',
      status: 'new' as const,
      ownerName: null,
    })),
  })),
});
const three = (first: string[]): Board => ({
  columns: [
    ...make(first, []).columns,
    { stage: { id: 's2', name: 'Stage 2', position: 3 }, total: 0, cards: [] },
  ],
});
const ids = () => pipelineStore.get().board?.columns.map((c) => c.cards.map((x) => x.id).join(''));
const load = (board: Board) => pipelineStore.loaded(pipelineStore.begin(), board);

beforeEach(() => {
  pipelineStore.clear();
  pipelineStore.open('p1');
  load(make(['a', 'b'], []));
});

describe('the pipeline store', () => {
  it('a failed move restores the card, says why and asks for the board again', () => {
    const before = pipelineStore.get().reloads;
    const started = pipelineStore.startMove('a', 's1');
    expect(ids()).toEqual(['b', 'a']);
    if (started) pipelineStore.endMove(started, 'No connection');
    expect(ids()).toEqual(['ab', '']);
    expect(pipelineStore.get()).toMatchObject({
      notice: { text: 'No connection', leadId: 'a' },
      reloads: before + 1,
    });
  });

  it('an answer that arrives during a move is dropped, and the board is asked for again after it', () => {
    const before = pipelineStore.get().reloads;
    const slow = pipelineStore.begin();
    const started = pipelineStore.startMove('a', 's1');
    pipelineStore.loaded(slow, make(['a', 'b'], []));
    expect(ids()).toEqual(['b', 'a']);
    expect(pipelineStore.get().reloads).toBe(before);
    if (started) pipelineStore.endMove(started);
    expect(pipelineStore.get().reloads).toBe(before + 1);
    expect(ids()).toEqual(['b', 'a']);
  });

  it('an answer asked for during a move and landing after it is dropped too', () => {
    const started = pipelineStore.startMove('a', 's1');
    const slow = pipelineStore.begin();
    if (started) pipelineStore.endMove(started);
    const before = pipelineStore.get().reloads;
    pipelineStore.loaded(slow, make(['a', 'b'], []));
    expect(ids()).toEqual(['b', 'a']);
    expect(pipelineStore.get().reloads).toBe(before + 1);
  });

  it('a deleted stage: the reason stays on screen through the reload', () => {
    const before = pipelineStore.get().reloads;
    const started = pipelineStore.startMove('a', 's1');
    if (started) pipelineStore.endMove(started, 'Gone');
    expect(pipelineStore.get().reloads).toBe(before + 1);
    load({ columns: make(['a', 'b'], []).columns.slice(0, 1) });
    expect(pipelineStore.get()).toMatchObject({
      notice: { text: 'Gone' },
      status: 'ready',
      stageId: 's0',
    });
  });

  it('a failed refresh keeps the board; a failed first load is an error', () => {
    pipelineStore.failed(pipelineStore.begin(), new Error('x'), 'Try again');
    expect(pipelineStore.get()).toMatchObject({
      status: 'ready',
      notice: { text: 'Try again', leadId: null },
    });
    pipelineStore.open('p1|filtered');
    pipelineStore.failed(pipelineStore.begin(), new Error('x'), 'Try again');
    expect(pipelineStore.get()).toMatchObject({ status: 'error', board: null });
  });

  it('a board that is not for this person any more does not stay on screen (M23-21)', () => {
    const closed = new ApiError('FORBIDDEN', 403);
    pipelineStore.failed(pipelineStore.begin(), closed, 'No access');
    expect(pipelineStore.get()).toMatchObject({ status: 'error', board: null, error: closed });
  });

  it('only the newest answer lands, and none of an older client project', () => {
    const first = pipelineStore.begin();
    const second = pipelineStore.begin();
    pipelineStore.loaded(second, make([], ['c']));
    pipelineStore.loaded(first, make(['old'], []));
    expect(ids()).toEqual(['', 'c']);

    const started = pipelineStore.startMove('c', 's0');
    pipelineStore.clear();
    pipelineStore.open('p2');
    load(make(['z'], []));
    if (started) pipelineStore.endMove(started, 'Late');
    expect(pipelineStore.get()).toMatchObject({ notice: null });
    expect(ids()).toEqual(['z', '']);
    expect(pipelineStore.reloadAfterMoves()).toBe(false);
  });

  it('R-P1: two failed moves of one lead put it back where the first started', () => {
    const one = pipelineStore.startMove('b', 's1');
    const two = pipelineStore.startMove('b', 's0');
    if (one) pipelineStore.endMove(one, 'First');
    expect(pipelineStore.get().notice).toBeNull(); // the second one decides
    expect(ids()).toEqual(['ba', '']);
    if (two) pipelineStore.endMove(two, 'Second');
    expect(pipelineStore.get().board?.columns.map((c) => c.total)).toEqual([2, 0]);
    expect(pipelineStore.get().notice?.text).toBe('Second');

    pipelineStore.loaded(pipelineStore.begin(), three(['a', 'b']));
    const first = pipelineStore.startMove('b', 's1');
    const next = pipelineStore.startMove('b', 's2');
    if (first) pipelineStore.endMove(first, 'First');
    if (next) pipelineStore.endMove(next, 'Second');
    expect(ids()).toEqual(['ab', '', '']);
  });

  it('R-P3: a refresh that works again takes back that it did not; why a lead was not moved stays', () => {
    pipelineStore.failed(pipelineStore.begin(), new Error('x'), 'No refresh');
    load(make(['a', 'b'], []));
    expect(pipelineStore.get().notice).toBeNull();
    const started = pipelineStore.startMove('a', 's1');
    if (started) pipelineStore.endMove(started, 'Not moved');
    pipelineStore.failed(pipelineStore.begin(), new Error('x'), 'No refresh');
    expect(pipelineStore.get().notice?.text).toBe('Not moved');
  });

  it('R-P6: a board that could not be asked for again after a stage change does not load for ever', () => {
    pipelineStore.retry();
    pipelineStore.failed(pipelineStore.begin(), new Error('x'), 'No refresh');
    expect(pipelineStore.get().status).toBe('ready');
  });

  it('R-P7: the board of another client project is never drawn', () => {
    expect(boardOf(pipelineStore.get(), 'p1').board).not.toBeNull();
    expect(boardOf(pipelineStore.get(), 'p2')).toMatchObject({ status: 'loading', board: null });
  });
});
