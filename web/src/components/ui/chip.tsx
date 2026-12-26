import type { ReactNode } from 'react';
import { cx } from '../../lib/cx.ts';
import { Icon, type IconName } from './icons.tsx';

// Chips mark lead status and connection health only (mockup rule). The dot and the text carry the meaning, never
// colour alone. Tones without a fill (nq, ok, warn, off) read as a dot plus text.
export type ChipTone = 'new' | 'mql' | 'sql' | 'nq' | 'ok' | 'warn' | 'bad' | 'off' | 'tag';

const BASE = 'inline-flex items-center gap-1.5 whitespace-nowrap text-label';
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

// The pipeline card's status: a rounded, tinted pill with ink text and a palette dot.
const PILL: Partial<Record<ChipTone, { chip: string; dot: string }>> = {
  new: { chip: 'bg-role-raised', dot: 'bg-yan-blue' },
  mql: {
    chip: 'bg-yan-blue/20 shadow-[inset_0_0_0_1px_var(--color-yan-blue)]',
    dot: 'bg-yan-blue',
  },
  sql: {
    chip: 'bg-yan-violet/25 shadow-[inset_0_0_0_1px_var(--color-yan-violet)]',
    dot: 'bg-yan-violet',
  },
  nq: { chip: 'shadow-[inset_0_0_0_1px_var(--color-role-danger)]', dot: 'bg-role-danger' },
};

export function Chip({
  tone,
  pill = false,
  icon,
  children,
}: {
  tone: ChipTone;
  /** Rounded and tinted, for a lead status on a card. */
  pill?: boolean;
  /** Drawn in place of the dot (a check for something finished). */
  icon?: IconName;
  children: ReactNode;
}) {
  const soft = pill ? PILL[tone] : undefined;
  const t = soft ?? TONE[tone];
  return (
    <span
      className={cx(
        BASE,
        soft
          ? 'h-[26px] rounded-full px-2.5 font-heading text-role-ink'
          : 'h-[22px] rounded-md font-label',
        t.chip,
      )}
    >
      {icon ? (
        <Icon name={icon} size="sm" />
      ) : tone === 'tag' ? null : (
        <span aria-hidden="true" className={cx('size-[7px] flex-none rounded-full', t.dot)} />
      )}
      {children}
    </span>
  );
}
