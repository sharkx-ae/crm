import { describe, expect, it } from 'vitest';
import { nameEdit } from './name-edit.ts';

describe('nameEdit', () => {
  it('cannot save an empty or blank name', () => {
    expect(nameEdit('Layla', '')).toEqual({ kind: 'empty' });
    expect(nameEdit('Layla', '   ')).toEqual({ kind: 'empty' });
  });

  it('closes without a call when nothing changed (spaces do not count)', () => {
    expect(nameEdit('Layla', 'Layla')).toEqual({ kind: 'unchanged' });
    expect(nameEdit('Layla', '  Layla ')).toEqual({ kind: 'unchanged' });
  });

  it('saves the trimmed new name, also for a lead with no name yet', () => {
    expect(nameEdit('Layla', ' Layla M ')).toEqual({ kind: 'save', name: 'Layla M' });
    expect(nameEdit(null, 'Omar')).toEqual({ kind: 'save', name: 'Omar' });
  });
});
