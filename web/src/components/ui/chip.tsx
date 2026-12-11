import type { ReactNode } from 'react';
import { cx } from '../../lib/cx.ts';

// Chips mark lead status and connection health only (mockup rule). The dot and the text carry the meaning, never
// colour alone. Tones without a fill (nq, ok, warn, off) read as a dot plus text.
export type ChipTone = 'new' | 'mql' | 'sql' | 'nq' | 'ok' | 'warn' | 'bad' | 'off' | 'tag';

const BASE =
  'inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-md text-label font-label';
const TONE: Record<ChipTone, { chip: string; dot: string }> = {
  new: {
    chip: 'bg-transparent px-2 text-role-ink shadow-[inset_0_0_0_1px_var(--color-role-line-strong)]',
    dot: 'border-[1.5px] border-role-ink',
  },
  // Blue and Violet fills carry a Deep Void label (4.7 and 6.3 : 1); Ember only draws the outline and the dot (R3 §7.4).
  mql: { chip: 'bg-yan-blue px-2 text-yan-void', dot: 'bg-yan-void' },
  sql: { chip: 'bg-yan-violet px-2 text-yan-void', dot: 'bg-yan-void' },
  nq: {
    chip: 'bg-transparent px-2 text-role-ink shadow-[inset_0_0_0_1px_var(--color-role-danger)]',
    dot: 'bg-role-danger',
  },
  ok: { chip: 'bg-transparent px-0 text-role-ink', dot: 'bg-yan-blue' },
  warn: { chip: 'bg-transparent px-0 text-role-ink', dot: 'bg-yan-rose' },
  bad: { chip: 'bg-role-accent-soft px-2 text-role-ink', dot: 'bg-role-danger' },
  off: { chip: 'bg-transparent px-0 text-role-ink-muted', dot: 'bg-role-ink-faint' },
  tag: {
    chip: 'bg-role-panel px-2 font-body text-role-ink-muted shadow-[inset_0_0_0_1px_var(--color-role-line)]',
    dot: '',
  },
};

export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  const t = TONE[tone];
  return (
    <span className={cx(BASE, t.chip)}>
      {tone === 'tag' ? null : (
        <span aria-hidden="true" className={cx('size-[7px] flex-none rounded-full', t.dot)} />
      )}
      {children}
    </span>
  );
}
