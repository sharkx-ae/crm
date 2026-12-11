'use client';

import { useTranslations } from 'next-intl';
import { Dialog } from 'radix-ui';
import { type ReactNode, type RefObject, useRef } from 'react';
import { cx } from '../../lib/cx.ts';
import { IconButton } from './button.tsx';
import { useFocusReturn } from './focus-return.ts';

// A centred dialog on a 30% ink scrim. Radix gives the focus trap and Esc; focus returns to whatever opened it.
// The first form field gets the focus on open (not the close button), as in the mockup.
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  footer,
  wide = false,
  returnFocusTo,
  onEscapeKeyDown,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  footer?: ReactNode;
  wide?: boolean;
  /** Where focus goes on close when the opener is gone (a dialog opened from a menu item): the menu's trigger. */
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Esc closes by default; call `event.preventDefault()` to handle it instead (a wizard going back a step). */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const t = useTranslations('ui');
  const body = useRef<HTMLDivElement>(null);
  const focusReturn = useFocusReturn(returnFocusTo);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-90 animate-sx-fade bg-role-scrim" />
        <div className="pointer-events-none fixed inset-0 z-96 grid place-items-center p-4">
          <Dialog.Content
            // Radix links a <Description> by itself; with none it wants the link switched off explicitly.
            {...(description ? {} : { 'aria-describedby': undefined })}
            onOpenAutoFocus={(e) => {
              focusReturn.remember();
              const first = body.current?.querySelector<HTMLElement>('input,select,textarea');
              if (first) {
                e.preventDefault();
                first.focus();
              }
            }}
            onCloseAutoFocus={focusReturn.restore}
            onEscapeKeyDown={onEscapeKeyDown}
            className={cx(
              'pointer-events-auto flex max-h-[calc(100dvh-32px)] w-full animate-sx-pop flex-col rounded-card border border-role-line bg-role-panel shadow-sx-md',
              wide ? 'max-w-[720px]' : 'max-w-[520px]',
            )}
          >
            <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 rail:px-6 rail:pt-5">
              <div className="min-w-0">
                <Dialog.Title className="font-heading text-section">{title}</Dialog.Title>
                {description ? (
                  <Dialog.Description className="mt-1 text-role-ink-muted">
                    {description}
                  </Dialog.Description>
                ) : null}
              </div>
              <Dialog.Close asChild>
                <IconButton label={t('close')} icon="x" />
              </Dialog.Close>
            </header>
            <div
              ref={body}
              className="flex flex-col gap-4 overflow-auto px-4 pt-1 pb-4 rail:px-6 rail:pb-5"
            >
              {children}
            </div>
            {footer ? (
              <footer className="flex flex-wrap justify-end gap-2 border-role-line border-t px-4 py-3 rail:px-6 rail:py-4">
                {footer}
              </footer>
            ) : null}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
