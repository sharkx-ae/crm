import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { setupStore } from '../data/setup-store.ts';
import { saveFailure, saveMappings, saveOutcome } from './save-mappings.ts';

const forms = [
  { id: 'f1', name: 'Form 1' },
  { id: 'f2', name: 'Form 2' },
  { id: 'f3', name: 'Form 3' },
];
const drafts = {
  f1: { Name: 'name', Phone: 'phone' },
  f2: { 'Full name': 'name', Mobile: 'phone' },
  f3: { Email: 'email' },
} as const;

describe('saveMappings (M23-19)', () => {
  it('saves every form with its own mapping, in order', async () => {
    const save = vi.fn(async () => undefined);
    const res = await saveMappings({ forms, drafts, save });
    expect(res).toEqual({ ok: true, saved: 3 });
    expect(save.mock.calls).toEqual([
      ['f1', drafts.f1],
      ['f2', drafts.f2],
      ['f3', drafts.f3],
    ]);
  });

  it('still sends the other forms their mappings when the drafts are emptied during the first save', async () => {
    setupStore.load({ ...drafts } as never);
    const sent: Record<string, unknown> = {};
    const res = await saveMappings({
      forms,
      drafts: setupStore.get().drafts,
      save: async (id, mapping) => {
        sent[id] = mapping;
        if (id === 'f1') setupStore.clear(); // the person went back: the screen closed and emptied the drafts
      },
    });
    expect(res).toEqual({ ok: true, saved: 3 });
    expect(sent).toEqual(drafts); // never {} for form 2 or form 3
  });

  it('never sends a mapping for a form that has no draft', async () => {
    const save = vi.fn(async () => undefined);
    const res = await saveMappings({ forms, drafts: { f2: { A: 'name' } }, save });
    expect(res).toEqual({ ok: true, saved: 1 });
    expect(save.mock.calls).toEqual([['f2', { A: 'name' }]]);
  });

  it('sends nothing for a form without questions: a first lead may have added them meanwhile', async () => {
    const save = vi.fn(async () => undefined);
    const res = await saveMappings({ forms, drafts: { f1: {}, f2: { A: 'name' } }, save });
    expect(res).toEqual({ ok: true, saved: 1 });
    expect(save.mock.calls).toEqual([['f2', { A: 'name' }]]);
  });

  it('tells which forms are saved when a later one fails', async () => {
    const onSaved = vi.fn();
    const save = async (id: string) => {
      if (id === 'f2') throw new ApiError('INTERNAL', 500);
    };
    await saveMappings({ forms, drafts, save, onSaved });
    expect(onSaved.mock.calls).toEqual([['f1', drafts.f1]]);
  });

  it('stops at the first failure and names that form', async () => {
    const boom = new Error('x');
    const save = vi.fn(async (id: string) => {
      if (id === 'f2') throw boom;
    });
    const res = await saveMappings({ forms, drafts, save });
    expect(res).toEqual({ ok: false, failed: [{ form: forms[1], error: boom }] });
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe('a failure after the screen was left', () => {
  const failSecond = (error: unknown) =>
    vi.fn(async (id: string) => {
      if (id === 'f2') throw error;
    });

  it('still saves the later forms, and reports the one that failed', async () => {
    const boom = new ApiError('INTERNAL', 500);
    const save = failSecond(boom);
    const res = await saveMappings({ forms, drafts, save, keepGoing: () => true });
    expect(save).toHaveBeenCalledTimes(3);
    expect(res).toEqual({ ok: false, failed: [{ form: forms[1], error: boom }] });
    expect(saveOutcome(res, false)).toBe('toast');
  });

  it('stops at the failure while the screen is open, and shows it there', async () => {
    const save = failSecond(new ApiError('INTERNAL', 500));
    const res = await saveMappings({ forms, drafts, save, keepGoing: () => false });
    expect(save).toHaveBeenCalledTimes(2);
    expect(saveOutcome(res, true)).toBe('inline');
  });

  it('sends nothing more and says nothing once the session changed', async () => {
    const save = failSecond(new ApiError('INTERNAL', 0, { kind: 'stale' }));
    const res = await saveMappings({ forms, drafts, save, keepGoing: () => true });
    expect(save).toHaveBeenCalledTimes(2);
    expect(saveOutcome(res, false)).toBe('silent');
  });

  it('names every form that was not saved, not only the first', async () => {
    const save = vi.fn(async () => {
      throw new ApiError('INTERNAL', 0, { kind: 'network' });
    });
    const res = await saveMappings({ forms, drafts, save, keepGoing: () => true });
    expect(res.ok ? null : saveFailure(res.failed).names).toBe('Form 1, Form 2, Form 3');
  });

  it('a form that is gone does not take the other forms with it', async () => {
    const gone = new ApiError('NOT_FOUND', 404);
    const save = failSecond(gone);
    const res = await saveMappings({ forms, drafts, save });
    expect(save).toHaveBeenCalledTimes(3); // Form 3 is still saved, with the screen open
    expect(saveOutcome(res, true)).toBe('gone');
    // Gone first, then a failure that a retry can solve: the screen stays, with what was typed.
    const down = new ApiError('INTERNAL', 500);
    const mixed = await saveMappings({
      forms,
      drafts,
      save: async (id) => {
        if (id === 'f1') throw gone;
        if (id === 'f3') throw down;
      },
    });
    expect(saveOutcome(mixed, true)).toBe('inline');
    expect(mixed.ok ? null : saveFailure(mixed.failed)).toEqual({
      names: 'Form 1, Form 3',
      error: down,
    });
  });

  it('leaves for a form that is gone', async () => {
    const res = await saveMappings({
      forms,
      drafts,
      save: failSecond(new ApiError('NOT_FOUND', 404)),
    });
    expect(saveOutcome(res, true)).toBe('gone');
  });
});

describe('the fields screen', () => {
  it('saves through saveMappings and never reads the store drafts per form while it saves', () => {
    const src = readFileSync('src/app/setup-fields.tsx', 'utf8');
    expect(src).toContain('saveMappings(');
    expect(src).not.toContain('setupStore.get().drafts[f.id]');
  });
});
