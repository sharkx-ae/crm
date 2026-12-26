// What pressing the tick or the Done key does in the quick name edit (M10 S9).
export type NameEdit =
  | { kind: 'empty' } // nothing to save: the tick stays off
  | { kind: 'unchanged' } // the field closes, no call is made
  | { kind: 'save'; name: string };

export function nameEdit(current: string | null, typed: string): NameEdit {
  const name = typed.trim();
  if (name === '') return { kind: 'empty' };
  if (name === (current ?? '').trim()) return { kind: 'unchanged' };
  return { kind: 'save', name };
}
