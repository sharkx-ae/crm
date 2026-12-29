import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardResponse, Stage } from '../../contracts/pipeline.ts';
import { ApiError } from '../api/error.ts';
import { stagesChanged } from '../data/signal.ts';
import { stageStore } from '../data/stage-store.ts';
import { fetchStages, moveStage } from './actions.ts';
import {
  deletePlan,
  deleteRefusal,
  leadCountText,
  movedOrder,
  stageError,
  stageReason,
  withLeadCounts,
} from './stages.ts';

const stage = (id: string, leadCount = 0): Stage => ({ id, name: id, position: 1, leadCount });
const list = [stage('a'), stage('b', 2), stage('c')];
const ids = (s: readonly Stage[]) => s.map((x) => x.id);

describe('moving a stage', () => {
  it('sends the whole list in the new order, and nothing past either end', () => {
    expect(movedOrder(list, 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movedOrder(list, 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(movedOrder(list, 'a', -1)).toBeNull();
    expect(movedOrder(list, 'c', 1)).toBeNull();
    expect(movedOrder(list, 'gone', 1)).toBeNull();
  });
});

describe('deleting a stage', () => {
  it('a stage with leads waits for a target; no target is chosen for the person', () => {
    expect(deletePlan(list, 'b', null, false)).toMatchObject({ asks: true, ready: false });
    expect(deletePlan(list, 'b', 'c', false)).toMatchObject({ ready: true, moveTo: 'c' });
    expect(deletePlan(list, 'b', 'b', false).ready).toBe(false);
    expect(deletePlan(list, 'b', 'gone', false).ready).toBe(false);
  });
  it('an empty stage just asks, and sends no target', () => {
    expect(deletePlan(list, 'a', 'c', false)).toMatchObject({
      asks: false,
      ready: true,
      moveTo: undefined,
    });
  });
  it('a stage that got its first lead meanwhile asks the question', () => {
    expect(deletePlan(list, 'a', null, true)).toMatchObject({ asks: true, ready: false });
  });
  it('the last stage and a stage that is gone cannot be deleted', () => {
    expect(deletePlan([stage('a')], 'a', null, false)).toMatchObject({ last: true, ready: false });
    expect(deletePlan(list, 'gone', null, false).ready).toBe(false);
  });
});

describe('lead counts and words', () => {
  it('takes the board total when the list says 0', () => {
    const board = { columns: [{ stage: stage('a'), total: 4, cards: [] }] } as BoardResponse;
    expect(withLeadCounts(list, board).map((s) => s.leadCount)).toEqual([4, 2, 0]);
  });
  it('the screens get the counts of the board today, and those of the list once the api counts there', async () => {
    const board = { columns: [{ stage: stage('a'), total: 4, cards: [] }] } as BoardResponse;
    const counts = async (inList: number) => {
      const pipeline = vi.fn().mockResolvedValue(board);
      const stages = vi.fn().mockResolvedValue({ stages: [stage('a', inList)] });
      const got = await fetchStages({ stages, pipeline }, 'p1');
      expect(pipeline).toHaveBeenCalledWith('p1', {}); // the whole board, never the filters of the Pipeline screen
      return got.map((s) => s.leadCount);
    };
    expect(await counts(0)).toEqual([4]);
    expect(await counts(5)).toEqual([5]); // with one test lead, which the board leaves out
  });
  it('says one lead and many leads', () => {
    expect([1, 0, 12, 1000].map(leadCountText)).toEqual([
      '1 lead',
      '0 leads',
      '12 leads',
      '1,000 leads',
    ]);
  });
  it('turns the api reasons into words', () => {
    const refused = (reason: string) => new ApiError('CONFLICT', 409, { details: { reason } });
    expect(stageError(refused('name_taken'))).toBe('A stage with this name already exists.');
    expect(stageError(refused('stage_cap'))).toContain('maximum of 20');
    expect(stageError(refused('last_stage'))).toBe('Keep at least one stage.');
    expect(stageError(refused('move_to_required'))).toContain('Choose where they go');
    expect(stageError(refused('move_to_required'))).toContain('test leads');
    expect(stageError(refused('stages'))).toContain('changed meanwhile');
    expect(stageError(new ApiError('NOT_FOUND', 404))).toBe('This stage no longer exists.');
    expect(stageReason(refused('constructor'))).toBeNull();
  });
});

describe('a change that failed', () => {
  it('never speaks of loading, and keeps the words that name a cause', () => {
    for (const e of [
      new ApiError('INTERNAL', 500),
      new ApiError('INTERNAL', 200, { kind: 'contract' }),
      new ApiError('VALIDATION', 422),
      new Error('x'),
    ]) {
      expect(stageError(e)).toContain('could not save');
      expect(stageError(e)).not.toContain('load');
    }
    expect(stageError(new ApiError('INTERNAL', 0, { kind: 'network' }))).toContain('connection');
    expect(stageError(new ApiError('FORBIDDEN', 403))).toContain('do not have access');
  });
  it('says that the chosen target is gone instead of asking the same question again', () => {
    const refused = new ApiError('VALIDATION', 422, { details: { reason: 'move_to_required' } });
    expect(deleteRefusal(refused, undefined)).toEqual({ ask: true, text: null });
    expect(deleteRefusal(refused, 'c')).toEqual({
      ask: true,
      text: 'The stage you chose no longer exists. Choose another one.',
    });
    const last = new ApiError('CONFLICT', 409, { details: { reason: 'last_stage' } });
    expect(deleteRefusal(last, 'c')).toEqual({ ask: false, text: 'Keep at least one stage.' });
  });
});

describe('the stage list and its moves', () => {
  beforeEach(() => stageStore.clear());
  const open = (stages = list) => stageStore.loaded(stageStore.begin('p1'), stages);

  it('two fast taps send one move', async () => {
    open();
    let answer: (v: { stages: Stage[] }) => void = () => {};
    const reorderStages = vi.fn(
      () =>
        new Promise<{ stages: Stage[] }>((done) => {
          answer = done;
        }),
    );
    const first = moveStage({ reorderStages }, 'p1', 'a', 1);
    expect(await moveStage({ reorderStages }, 'p1', 'a', 1)).toBe('skipped');
    answer({ stages: [stage('b'), stage('a'), stage('c')] });
    expect(await first).toBe('moved');
    expect(reorderStages.mock.calls).toEqual([['p1', ['b', 'a', 'c']]]);
    // The next move starts from the order the api answered, and keeps the counts it does not send.
    expect(ids(stageStore.get().stages)).toEqual(['b', 'a', 'c']);
    expect(stageStore.get().stages[0]?.leadCount).toBe(2);
    expect(stageStore.get().moving).toBe(false);
  });

  it('a late answer for the client project before does not unlock the moves of the one on screen', async () => {
    open();
    const answers: ((v: { stages: Stage[] }) => void)[] = [];
    const reorderStages = vi.fn(
      () => new Promise<{ stages: Stage[] }>((done) => void answers.push(done)),
    );
    const old = moveStage({ reorderStages }, 'p1', 'a', 1);
    stageStore.clear();
    stageStore.loaded(stageStore.begin('p2'), [stage('x'), stage('y')]);
    const now = moveStage({ reorderStages }, 'p2', 'x', 1);
    answers[0]?.({ stages: list });
    await old;
    expect(stageStore.get().moving).toBe(true);
    expect(await moveStage({ reorderStages }, 'p2', 'x', 1)).toBe('skipped');
    expect(ids(stageStore.get().stages)).toEqual(['x', 'y']);
    answers[1]?.({ stages: [stage('y'), stage('x')] });
    await now;
    expect(stageStore.get().moving).toBe(false);
  });

  it('a refused move because the list changed asks for the list again', async () => {
    open();
    const bump = vi.spyOn(stagesChanged, 'bump');
    const refused = new ApiError('VALIDATION', 422, { details: { reason: 'stages' } });
    const reorderStages = vi.fn().mockRejectedValue(refused);
    await expect(moveStage({ reorderStages }, 'p1', 'a', 1)).rejects.toBe(refused);
    expect(bump).toHaveBeenCalledTimes(1);
    expect(stageStore.get().moving).toBe(false);
    bump.mockRestore();
  });

  it('a list asked for before a write, another project or a sign-out never replaces what is shown', () => {
    open();
    const before = stageStore.begin('p1');
    stageStore.write('p1', (s) => s.slice(1));
    expect(stageStore.loaded(before, list)).toBe(false);
    expect(ids(stageStore.get().stages)).toEqual(['b', 'c']);
    const old = stageStore.begin('p1');
    stageStore.begin('p2');
    expect(stageStore.loaded(old, list)).toBe(false);
    expect(stageStore.get().stages).toEqual([]);
    const late = stageStore.begin('p2');
    stageStore.clear();
    expect(stageStore.loaded(late, list)).toBe(false);
    expect(stageStore.get().stages).toEqual([]);
  });

  it('a failed refresh keeps the list and asks to be told', () => {
    open();
    expect(stageStore.failed(stageStore.begin('p1'), new Error('x'))).toBe(true);
    expect(stageStore.get().status).toBe('ready');
    expect(stageStore.failed(stageStore.begin('p2'), new Error('x'))).toBe(false);
    expect(stageStore.get().status).toBe('error');
  });

  it('a list that is not for this person any more goes (M23-21)', () => {
    open();
    expect(stageStore.failed(stageStore.begin('p1'), new ApiError('FORBIDDEN', 403))).toBe(false);
    expect(stageStore.get()).toMatchObject({ status: 'error', stages: [] });
  });
});
