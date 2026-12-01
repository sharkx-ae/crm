'use client';

import { useTranslations } from 'next-intl';
import { cx } from '../../lib/cx.ts';
import { Icon } from '../ui/icons.tsx';

/**
 * The numbered stages of a connect flow (Sign in, Choose Page, Choose forms, Check the fields). Done stages show a
 * tick, the current one is filled ink with its name, the rest are outlined. On a narrow screen only the current
 * name is shown, so four stages still fit in 390px. `current === stages.length` means every stage is done.
 */
export function WizardStages({ stages, current }: { stages: readonly string[]; current: number }) {
  const t = useTranslations('integrations.wizard');
  const shown = Math.min(current + 1, stages.length);
  return (
    <ol
      aria-label={t('progress', { n: shown, total: stages.length })}
      className="m-0 flex list-none items-center gap-2 p-0"
    >
      {stages.map((label, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li
            key={label}
            aria-current={here ? 'step' : undefined}
            className={cx('flex items-center gap-2', here ? 'min-w-0' : 'flex-none')}
          >
            <span
              aria-hidden="true"
              className={cx(
                'grid size-6 flex-none place-items-center rounded-full font-label text-label tabular-nums',
                done && 'bg-sx-red-soft text-sx-black',
                here && 'bg-sx-black text-white',
                !done && !here && 'border border-sx-line text-sx-muted',
              )}
            >
              {done ? <Icon name="check" size="sm" /> : i + 1}
            </span>
            <span
              className={cx(
                'truncate text-label',
                here ? 'font-label text-sx-black' : 'hidden text-sx-muted rail:inline',
              )}
            >
              {label}
              {done ? <span className="sr-only"> ({t('stageDone')})</span> : null}
            </span>
            {i < stages.length - 1 ? (
              <span
                aria-hidden="true"
                className="hidden h-px w-4 flex-none bg-sx-line rail:block"
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
