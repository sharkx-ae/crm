import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { setupStore } from '../data/setup-store.ts';
import { saveMappings } from './save-mappings.ts';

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

  it('stops at the first failure and names that form', async () => {
    const boom = new Error('x');
    const save = vi.fn(async (id: string) => {
      if (id === 'f2') throw boom;
    });
    const res = await saveMappings({ forms, drafts, save });
    expect(res).toEqual({ ok: false, form: forms[1], error: boom });
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe('the fields screen', () => {
  it('saves through saveMappings and never reads the store drafts per form while it saves', () => {
    const src = readFileSync('src/app/setup-fields.tsx', 'utf8');
    expect(src).toContain('saveMappings(');
    expect(src).not.toContain('setupStore.get().drafts[f.id]');
  });
});
