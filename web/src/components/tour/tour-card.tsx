'use client';

import { useTranslations } from 'next-intl';
import { Popover as RadixPopover } from 'radix-ui';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import { Button, IconButton } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';

export type TourCardMode = 'center' | 'sheet' | 'anchor';

function Dots({ total, index }: { total: number; index: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span
          // Dots are a positional scale: the index is the step, and the list is never reordered.
          // biome-ignore lint/suspicious/noArrayIndexKey: positional scale
          key={i}
          className={
            i === index
              ? 'size-1.5 rounded-full bg-role-accent'
              : 'size-1.5 rounded-full bg-role-line'
          }
        />
      ))}
    </div>
  );
}

/**
 * The step card: Sora title, Manrope body, mono step counter. Done is the one Spectrum button.
 * Back, Next, Skip and close are plain. Focus stays in the card until the tour closes.
 */
export function TourCard({
  mode,
  title,
  body,
  index,
  total,
  placement,
  anchorStyle,
  onBack,
  onNext,
  onSkip,
}: {
  mode: TourCardMode;
  title: string;
  body: string;
  index: number;
  total: number;
  placement: 'top' | 'right' | 'bottom' | 'left';
  anchorStyle?: { top: number; insetInlineStart: number; width: number; height: number };
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = useTranslations('tour');
  const rootRef = useRef<HTMLDivElement>(null);
  const last = index >= total - 1;
  const live = t('live', { current: index + 1, total, title });

  useEffect(() => {
    rootRef.current?.querySelector<HTMLButtonElement>('#tour-next')?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !rootRef.current) return;
    const items = [...rootRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
    const first = items[0];
    const end = items[items.length - 1];
    if (!first || !end) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      end.focus();
    } else if (!event.shiftKey && document.activeElement === end) {
      event.preventDefault();
      first.focus();
    }
  };

  const panel = (
    <div
      ref={rootRef}
      data-tour-layer
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-step-title"
      aria-describedby="tour-step-body"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="w-full max-w-[360px] rounded-card border border-role-line bg-role-panel p-5 text-start shadow-sx-md motion-safe:animate-sx-pop"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="yan-label text-[11px] text-role-ink-muted">
          {t('progress', { current: index + 1, total })}
        </p>
        <IconButton icon="x" label={t('close')} onClick={onSkip} className="-me-2 -mt-1" />
      </div>
      <h2 id="tour-step-title" className="mt-3 font-heading text-section text-role-ink">
        {title}
      </h2>
      <p id="tour-step-body" className="mt-2 text-body text-role-ink">
        {body}
      </p>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
      {/* The dots have their own row: seven of them and three buttons do not fit side by side in the card. */}
      <div className="mt-5">
        <Dots total={total} index={index} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onSkip} className="-ms-3.5">
          {t('skip')}
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} disabled={index === 0}>
            <Icon name="left" size="sm" flip />
            {t('back')}
          </Button>
          <Button
            id="tour-next"
            variant={last ? 'primary' : 'secondary'}
            size="sm"
            arrow={!last}
            onClick={onNext}
          >
            {last ? t('done') : t('next')}
          </Button>
        </div>
      </div>
    </div>
  );

  if (mode === 'anchor' && anchorStyle) {
    return (
      <RadixPopover.Root open>
        <RadixPopover.Anchor asChild>
          <div className="pointer-events-none fixed z-[121]" style={anchorStyle} />
        </RadixPopover.Anchor>
        <RadixPopover.Portal>
          <RadixPopover.Content
            data-tour-layer
            role="presentation"
            side={placement}
            sideOffset={12}
            collisionPadding={16}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              onSkip();
            }}
            onInteractOutside={(event) => event.preventDefault()}
            className="z-[130] me-3 ms-3 outline-none"
          >
            {panel}
          </RadixPopover.Content>
        </RadixPopover.Portal>
      </RadixPopover.Root>
    );
  }

  const frame =
    mode === 'sheet'
      ? 'pointer-events-none fixed start-0 end-0 bottom-0 z-[130] p-3'
      : 'pointer-events-none fixed inset-0 z-[130] grid place-items-center p-4';
  return (
    <div className={frame}>
      <div className="pointer-events-auto">{panel}</div>
    </div>
  );
}
