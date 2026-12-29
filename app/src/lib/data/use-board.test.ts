import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BoardResponse } from '../../contracts/pipeline.ts';
import { ApiError } from '../api/error.ts';
import { mount } from '../testing/hooks.ts';
import { pipelineStore } from './pipeline-store.ts';
import { useBoard } from './use-board.ts';

const h = vi.hoisted(() => ({ api: { pipeline: vi.fn() }, focus: [] as (() => void)[] }));
vi.mock('react', async (load) => (await import('../testing/hooks.ts')).fakeReact(await load()));
vi.mock('expo-router', () => ({
  useFocusEffect: (run: () => void) => {
    if (h.focus[0] !== run) {
      h.focus = [run];
      run();
    }
  },
}));
vi.mock('../session/session-context.tsx', () => ({ useSession: () => ({ api: h.api }) }));

const board: BoardResponse = {
  columns: ['s0', 's1'].map((id, i) => ({
    stage: { id, name: id, position: i + 1 },
    total: i === 0 ? 1 : 0,
    cards:
      i === 0
        ? [
            {
              id: 'a',
              name: null,
              campaign: null,
              source: 'meta',
              createdAt: '2026-12-26T10:00:00.000Z',
              status: 'new',
              ownerName: null,
            },
          ]
        : [],
  })),
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const comeBack = () => h.focus[0]?.();

let unmount: () => void = () => undefined;
const open = <T>(hook: () => T) => {
  const screen = mount(hook);
  unmount = screen.unmount;
  return screen;
};
afterEach(() => unmount()); // also after a failure: two boards on one store would ask for ever
beforeEach(() => {
  pipelineStore.clear();
  h.focus = [];
  h.api.pipeline.mockReset().mockResolvedValue(board);
});

it('R-P8: coming back during a move asks for the board after the move, so leads past the 50th appear', async () => {
  const screen = open(() => useBoard('p1'));
  await settle();
  const started = pipelineStore.startMove('a', 's1');
  const calls = h.api.pipeline.mock.calls.length;
  comeBack();
  expect(h.api.pipeline).toHaveBeenCalledTimes(calls);
  if (started) pipelineStore.endMove(started);
  screen.now();
  expect(h.api.pipeline).toHaveBeenCalledTimes(calls + 1);
});

it('R-P3: a reason that was read is not on screen at the next visit', async () => {
  const screen = open(() => useBoard('p1'));
  await settle();
  h.api.pipeline.mockRejectedValue(new ApiError('INTERNAL', 0, { kind: 'network' }));
  comeBack();
  await settle();
  expect(screen.now().state.notice).not.toBeNull();
  screen.unmount();
  expect(pipelineStore.get().notice).toBeNull();
});

it('R-P7: another client project never shows the board of the one before', async () => {
  let project = 'p1';
  const shown: boolean[] = [];
  const screen = open(() => {
    const { state } = useBoard(project);
    if (project === 'p2') shown.push(state.board !== null);
    return state;
  });
  await settle();
  expect(screen.now().board).not.toBeNull();
  h.api.pipeline.mockReturnValue(new Promise(() => undefined));
  project = 'p2';
  screen.render();
  expect(shown.length).toBeGreaterThan(0);
  expect(shown).not.toContain(true);
});
