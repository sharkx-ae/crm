import { describe, expect, it, vi } from 'vitest';
import type { ProjectOption } from '../../contracts/projects.ts';
import { canChoose, openProject, resolveProject, sameOptionIds } from './project-choice.ts';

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

describe('sameOptionIds', () => {
  it('is true for the same projects in the same order, false when one went or came', () => {
    expect(sameOptionIds([A, B], [A, B])).toBe(true);
    expect(sameOptionIds([A, B], [A])).toBe(false);
    expect(sameOptionIds([A, B], [B, A])).toBe(false);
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
