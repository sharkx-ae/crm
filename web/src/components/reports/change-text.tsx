import { cx } from '../../lib/cx.ts';
import type { PeriodChange } from '../../lib/reports/dimensions.ts';
import { Icon } from '../ui/icons.tsx';

/**
 * The change against the period before, as an arrow icon and words: the direction is written out for screen readers
 * and shown by the arrow, never by colour alone (R14). `text` is the finished sentence ("12.5% vs previous 30 days").
 */
export function ChangeText({
  change,
  text,
  title,
  upLabel,
  downLabel,
  className,
}: {
  change: PeriodChange;
  text: string;
  /** The whole sentence, as a tooltip. */
  title?: string;
  upLabel: string;
  downLabel: string;
  className?: string;
}) {
  return (
    <span
      data-change={change.kind}
      title={title}
      className={cx('inline-flex items-center gap-1 tabular-nums', className)}
    >
      {change.kind === 'up' || change.kind === 'down' ? (
        <>
          <Icon name={change.kind === 'up' ? 'up' : 'down'} size="sm" />
          <span className="sr-only">{change.kind === 'up' ? upLabel : downLabel}: </span>
        </>
      ) : null}
      <span>{text}</span>
    </span>
  );
}
