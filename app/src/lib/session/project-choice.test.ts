import { describe, expect, it } from 'vitest';
import type { ProjectOption } from '../../contracts/projects.ts';
import { canChoose, resolveProject, sameOptionIds } from './project-choice.ts';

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
