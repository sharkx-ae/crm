import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadDetail } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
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
});
