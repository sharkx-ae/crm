import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectOption } from '../../contracts/projects.ts';
import {
  canChoose,
  openProject,
  resolveProject,
  sameOptions,
  settledProject,
} from './project-choice.ts';

const option = (id: string) => ({ id, name: id }) as unknown as ProjectOption;
const A = option('a');
const B = option('b');

describe('resolveProject', () => {
  it('shows the chosen project when it is an option', () => {
    expect(resolveProject([A, B], 'b')).toBe(B);
  });

  it('falls back to the first one when nothing is chosen or the chosen one was taken away', () => {
    expect(resolveProject([A, B], null)).toBe(A);
    expect(resolveProject([A], 'b')).toBe(A);
  });

  it('is null with no project at all (staff with no client project)', () => {
    expect(resolveProject([], null)).toBeNull();
  });
});

describe('canChoose (M10 S8)', () => {
  it('depends only on having more than one project, so a client user in two projects can switch', () => {
    expect(canChoose([A, B])).toBe(true);
  });

  it('is false with one project or none: no chip', () => {
    expect(canChoose([A])).toBe(false);
    expect(canChoose([])).toBe(false);
  });
});

describe('sameOptions', () => {
  it('is true for the same projects in the same order, false when one went or came', () => {
    expect(sameOptions([A, B], [A, B])).toBe(true);
    expect(sameOptions([A, B], [A])).toBe(false);
    expect(sameOptions([A, B], [B, A])).toBe(false);
    expect(sameOptions([A], [{ ...A, name: 'new name' }])).toBe(false);
  });
});

// M23-17: a row in Connections, or a tapped notification, names a client project. It is shown only once it is the chosen one.
describe('openProject', () => {
  it('chooses a project that is in the list, without asking again', async () => {
    const fetchOptions = vi.fn();
    expect(await openProject([A, B], 'b', fetchOptions)).toEqual({ ok: true, options: null });
    expect(fetchOptions).not.toHaveBeenCalled();
  });

  it('asks for the list again for a project made after sign-in, and chooses it when it is there', async () => {
    const C = option('c');
    const fetchOptions = vi.fn(async () => [A, B, C]);
    expect(await openProject([A, B], 'c', fetchOptions)).toEqual({ ok: true, options: [A, B, C] });
    expect(fetchOptions).toHaveBeenCalledTimes(1);
  });

  it('opens nothing when the project is still not in the list, so the old one is never shown for it', async () => {
    const fetchOptions = vi.fn(async () => [A, B]);
    expect(await openProject([A, B], 'c', fetchOptions)).toEqual({ ok: false, options: [A, B] });
  });

  it('opens nothing when the list cannot be loaded', async () => {
    const fetchOptions = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await openProject([A], 'c', fetchOptions)).toEqual({ ok: false, options: null });
  });
});

// Review of M23-17: an answer that comes late is dropped when the session changed, or when it is not the latest tap.
describe('openProject: late answers', () => {
  it('drops the list when the session changed while it loaded (sign-out, then another person signs in)', async () => {
    const C = option('c');
    let same = true;
    const fetchOptions = vi.fn(async () => {
      same = false; // the person signed out and someone else signed in during the call
      return [A, B, C];
    });
    expect(await openProject([A], 'c', fetchOptions, () => same)).toEqual({
      ok: false,
      options: null,
    });
  });

  it('chooses nothing for a tap that is no longer the latest, even for a project in the list', async () => {
    expect(await openProject([A, B], 'b', vi.fn(), () => false)).toEqual({
      ok: false,
      options: null,
    });
  });

  it('chooses nothing when the person left the screen while the list loaded', async () => {
    const C = option('c');
    let onScreen = true;
    const fetchOptions = vi.fn(async () => {
      onScreen = false;
      return [A, C];
    });
    expect(await openProject([A], 'c', fetchOptions, () => onScreen)).toEqual({
      ok: false,
      options: null,
    });
  });
});

describe('the client project a form or the Leads filters belong to (M17 S4)', () => {
  const at = (status: 'loading' | 'error' | 'ready', projectId: string | null = null) => ({
    signedIn: true,
    status,
    projectId,
  });

  it('stays while the same one is read again, also when that fails', () => {
    expect(settledProject('a', at('loading'))).toBe('a');
    expect(settledProject('a', at('error'))).toBe('a');
    expect(settledProject('a', at('ready', 'a'))).toBe('a');
  });

  it('changes with another project (picked, tapped, or taken away), with none left, and at sign-out', () => {
    expect(settledProject('a', at('ready', 'b'))).toBe('b');
    expect(settledProject('a', at('ready', null))).toBeNull();
    expect(settledProject('a', { ...at('loading'), signedIn: false })).toBeNull();
    expect(settledProject(null, at('loading'))).toBeNull();
  });

  it('a settings form starts anew for another project, and the Leads filters follow the same rule', () => {
    const kept = readFileSync('src/components/settings/kept-project.tsx', 'utf8');
    expect(kept).toContain('<Fragment key={held.current}>{children(held.current)}</Fragment>');
    const leads = readFileSync('src/lib/data/leads-query.tsx', 'utf8');
    expect(leads).toMatch(/if \(next === owner\.current\) return;[\s\S]*setFilters\(NO_FILTERS\)/);
  });
});
