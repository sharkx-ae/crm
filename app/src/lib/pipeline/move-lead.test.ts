import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadDetail } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { t } from '../i18n/index.ts';
import type { Board } from './board.ts';
import { moveLead } from './move-lead.ts';

const board = (): Board => ({
  columns: [['a'], []].map((ids, i) => ({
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
const detail = (name: string) => ({ lead: { id: 'a', name } }) as unknown as LeadDetail;
const stage = { id: 's1', name: 'Stage 1' };
const never = new Promise<unknown>(() => undefined);
const tick = () => new Promise((r) => setTimeout(r, 0));
const deferred = <T>() => {
  let resolve: (v: T) => void = () => undefined;
  let reject: (e: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
// What a sign-out or another client project does to both stores (project-context.tsx).
const emptyAll = () => {
  leadStore.clear();
  pipelineStore.clear();
};

beforeEach(() => {
  emptyAll();
  pipelineStore.open('p1');
  pipelineStore.loaded(pipelineStore.begin(), board());
  leadStore.set('a', detail('before'));
});

describe('moveLead', () => {
  it('says so, and refreshes the lead that is open', async () => {
    const toast = vi.fn();
    const api = { moveLead: vi.fn(async () => ({})), lead: vi.fn(async () => detail('after')) };
    await moveLead(api, toast, 'p1', 'a', stage);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(leadStore.get('a')).toEqual(detail('after'));
  });

  it('M23-10: a lead that arrives after sign-out is not put back in memory', async () => {
    const answer = deferred<LeadDetail>();
    const api = { moveLead: async () => ({}), lead: vi.fn(() => answer.promise) };
    const moving = moveLead(api, vi.fn(), 'p1', 'a', stage);
    await vi.waitFor(() => expect(api.lead).toHaveBeenCalled());
    emptyAll();
    answer.resolve(detail('old person'));
    await moving;
    expect(leadStore.get('a')).toBeUndefined();
  });

  it('M23-10: nor does it replace the same lead opened by the next person', async () => {
    const answer = deferred<LeadDetail>();
    const api = { moveLead: async () => ({}), lead: vi.fn(() => answer.promise) };
    const moving = moveLead(api, vi.fn(), 'p1', 'a', stage);
    await vi.waitFor(() => expect(api.lead).toHaveBeenCalled());
    emptyAll();
    leadStore.set('a', detail('next person'));
    answer.resolve(detail('old person'));
    await moving;
    expect(leadStore.get('a')).toEqual(detail('next person'));
  });

  it('a move answered after sign-out says nothing and asks for nothing', async () => {
    const answer = deferred<unknown>();
    const toast = vi.fn();
    const api = { moveLead: () => answer.promise, lead: vi.fn(async () => detail('x')) };
    const moving = moveLead(api, toast, 'p1', 'a', stage);
    emptyAll();
    answer.resolve({});
    await moving;
    expect(toast).not.toHaveBeenCalled();
    expect(api.lead).not.toHaveBeenCalled();
  });

  it('a failed move puts the card back and says why', async () => {
    const toast = vi.fn();
    const api = {
      moveLead: async () => {
        throw new ApiError('INTERNAL', 0, { kind: 'network' });
      },
      lead: vi.fn(async () => detail('x')),
    };
    await moveLead(api, toast, 'p1', 'a', stage);
    expect(toast).not.toHaveBeenCalled();
    expect(pipelineStore.get().board?.columns[0]?.cards).toHaveLength(1);
    expect(pipelineStore.get().notice).toBeTruthy();
  });

  it('R-P1: a second move of the same lead is sent after the first has answered', async () => {
    const answers = [deferred<unknown>(), deferred<unknown>()];
    let n = 0;
    const api = {
      moveLead: vi.fn((_p: string, _l: string, _s: string) => answers[n++]?.promise ?? never),
      lead: vi.fn(async () => detail('x')),
    };
    const one = moveLead(api, vi.fn(), 'p1', 'a', stage);
    const two = moveLead(api, vi.fn(), 'p1', 'a', { id: 's0', name: 'Stage 0' });
    await tick();
    expect(api.moveLead.mock.calls.map((c) => c[2])).toEqual(['s1']);
    answers[0]?.resolve({});
    await one;
    await tick();
    expect(api.moveLead.mock.calls.map((c) => c[2])).toEqual(['s1', 's0']);
    answers[1]?.resolve({});
    await two;
    expect(pipelineStore.get().board?.columns[0]?.cards).toHaveLength(1);
  });

  it('R-P1: of three fast moves the last waits for the second, not only for the first', async () => {
    const answers = [deferred<unknown>(), deferred<unknown>(), deferred<unknown>()];
    let n = 0;
    const api = {
      moveLead: vi.fn(() => answers[n++]?.promise ?? never),
      lead: vi.fn(async () => detail('x')),
    };
    const to = [stage, { id: 's0', name: 'Stage 0' }, stage];
    const moves = to.map((s) => moveLead(api, vi.fn(), 'p1', 'a', s));
    answers[0]?.resolve({});
    await tick();
    expect(api.moveLead).toHaveBeenCalledTimes(2);
    answers[1]?.resolve({});
    await tick();
    expect(api.moveLead).toHaveBeenCalledTimes(3);
    answers[2]?.resolve({});
    await Promise.all(moves);
  });

  it('R-P1: a waiting move never goes out after a sign-out', async () => {
    const first = deferred<unknown>();
    const api = { moveLead: vi.fn(() => first.promise), lead: vi.fn(async () => detail('x')) };
    const one = moveLead(api, vi.fn(), 'p1', 'a', stage);
    const two = moveLead(api, vi.fn(), 'p1', 'a', { id: 's0', name: 'Stage 0' });
    emptyAll();
    first.resolve({});
    await Promise.all([one, two]);
    expect(api.moveLead).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an answer that ends the session', new ApiError('UNAUTHENTICATED', 401)],
    ['an answer of a session that is gone', new ApiError('INTERNAL', 0, { kind: 'stale' })],
  ])(
    'R-P10: after %s a waiting move is not sent, before the board is emptied',
    async (_n, over) => {
      const first = deferred<unknown>();
      const api = { moveLead: vi.fn(() => first.promise), lead: vi.fn(async () => detail('x')) };
      const one = moveLead(api, vi.fn(), 'p1', 'a', stage);
      const two = moveLead(api, vi.fn(), 'p1', 'a', { id: 's0', name: 'Stage 0' });
      const three = moveLead(api, vi.fn(), 'p1', 'a', stage);
      first.reject(over);
      await Promise.all([one, two, three]);
      expect(api.moveLead).toHaveBeenCalledTimes(1);
    },
  );

  // Another client project and back (or the next person), with the first move still without an answer.
  it.each([
    ['works', (a: ReturnType<typeof deferred<unknown>>) => a.resolve({})],
    [
      'is dropped because the session changed',
      (a: ReturnType<typeof deferred<unknown>>) =>
        a.reject(new ApiError('INTERNAL', 0, { kind: 'stale' })),
    ],
  ])(
    'R-P13: after a project change and back a move waits for the one before, which %s',
    async (_n, end) => {
      const first = deferred<unknown>();
      const send = vi.fn((_p: string, _l: string, _s: string): Promise<unknown> => first.promise);
      const api = { moveLead: send, lead: vi.fn(async () => detail('x')) };
      const toast = vi.fn();
      const old = moveLead(api, toast, 'p1', 'a', stage);
      const dropped = moveLead(api, toast, 'p1', 'a', { id: 's0', name: 'Stage 0' });
      emptyAll();
      pipelineStore.open('p1');
      pipelineStore.loaded(pipelineStore.begin(), board());
      const again = moveLead(api, toast, 'p1', 'a', stage);
      await tick();
      expect(send).toHaveBeenCalledTimes(1);
      send.mockResolvedValue({});
      end(first);
      await Promise.all([old, dropped, again]);
      expect(send).toHaveBeenCalledTimes(2); // the one that waited when the project changed is not sent
      expect(toast).toHaveBeenCalledTimes(1);
      // Nothing is left that a later move would wait for.
      const last = pipelineStore.startMove('a', 's0');
      expect(last && pipelineStore.earlier(last)).toBeUndefined();
      if (last) pipelineStore.endMove(last);
    },
  );

  it('R-P11: two moves that read the open lead at the same time both end', async () => {
    const answers = [deferred<LeadDetail>(), deferred<LeadDetail>()];
    let n = 0;
    const api = {
      moveLead: async () => ({}),
      lead: vi.fn(() => answers[n++]?.promise ?? Promise.resolve(detail('last'))),
    };
    const one = moveLead(api, vi.fn(), 'p1', 'a', stage);
    const two = moveLead(api, vi.fn(), 'p1', 'a', { id: 's0', name: 'Stage 0' });
    await vi.waitFor(() => expect(api.lead).toHaveBeenCalledTimes(2));
    answers[1]?.resolve(detail('second'));
    answers[0]?.resolve(detail('first'));
    await Promise.all([one, two]);
    expect(api.lead).toHaveBeenCalledTimes(3);
    expect(leadStore.get('a')).toEqual(detail('last'));
  });

  it('R-P11: a mark saved while the open lead is read again is not undone by the older answer', async () => {
    const old = deferred<LeadDetail>();
    const api = {
      moveLead: async () => ({}),
      lead: vi.fn(async () => detail('new')).mockReturnValueOnce(old.promise),
    };
    const moving = moveLead(api, vi.fn(), 'p1', 'a', stage);
    await vi.waitFor(() => expect(api.lead).toHaveBeenCalled());
    leadStore.patch('a', { name: 'new' } as LeadDetail['lead']);
    old.resolve(detail('old'));
    await moving;
    expect(leadStore.get('a')).toEqual(detail('new'));
  });

  it('R-P12: a lost answer says to refresh first: when the refresh fails too, the old stage is still on screen', () => {
    expect(t('pipeline.moveUnknown')).toMatch(/refresh the board/i);
  });

  it.each(['network', 'timeout', 'contract'] as const)(
    'R-P2: a lost answer (%s) never says that the lead was not moved, and asks for the board',
    async (kind) => {
      const before = pipelineStore.get().reloads;
      const api = {
        moveLead: async () => {
          throw new ApiError('INTERNAL', 0, { kind });
        },
        lead: vi.fn(async () => detail('x')),
      };
      await moveLead(api, vi.fn(), 'p1', 'a', stage);
      expect(pipelineStore.get().notice?.text).toBe(t('pipeline.moveUnknown'));
      expect(pipelineStore.get().reloads).toBe(before + 1);
    },
  );

  it('R-P2: a refusal still says that it was not moved', async () => {
    const api = {
      moveLead: async () => {
        throw new ApiError('NOT_FOUND', 404);
      },
      lead: vi.fn(async () => detail('x')),
    };
    await moveLead(api, vi.fn(), 'p1', 'a', stage);
    expect(pipelineStore.get().notice?.text).toContain(t('pipeline.notMoved'));
  });
});
