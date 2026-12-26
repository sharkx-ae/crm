'use client';

import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.ts';
import { useControlA11y } from './field.tsx';

export type FieldSize = 'md' | 'sm';

// Shared by Input, Textarea and Select: 40px (34 small), 10px radius, a strong hairline, 3px red focus ring.
// Placeholder uses sx-muted: the brand does not allow #a49f9f for text on white.
// CONTROL_BASE has no width: the Select sets its own (full, or `fit` for a toolbar), since classes do not merge.
export const CONTROL_BASE =
  'focus-ring rounded-field border border-role-line-strong bg-role-panel px-3 text-body text-role-ink transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-role-ink-muted hover:border-role-ink-faint focus-visible:border-role-ink disabled:cursor-not-allowed disabled:opacity-60';
export const CONTROL = `block w-full min-w-0 ${CONTROL_BASE}`;
export const CONTROL_HEIGHT: Record<FieldSize, string> = {
  md: 'h-10',
  sm: 'h-[34px] text-label',
};

// Emails, phone numbers, passwords and times keep their LTR order inside Arabic pages. Names and free text set no
// `dir`, so they inherit the page: `dir="auto"` looks right once something is typed, but an EMPTY auto input
// resolves to LTR, which puts an Arabic placeholder and the caret on the wrong side of an RTL page (the browser
// still shapes whatever is typed correctly). Use `UserText` (`bdi dir="auto"`) to DISPLAY typed text.
const LTR_TYPES = new Set([
  'email',
  'tel',
  'url',
  'password',
  'number',
  'time',
  'date',
  'datetime-local',
]);

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  size?: FieldSize;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ size = 'md', className, type = 'text', dir, ...rest }: InputProps) {
  const a11y = useControlA11y(rest);
  return (
    <input
      {...rest}
      {...a11y}
      type={type}
      dir={dir ?? (LTR_TYPES.has(type) ? 'ltr' : undefined)}
      className={cx(CONTROL, CONTROL_HEIGHT[size], className)}
    />
  );
}

export type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'size'> & {
  size?: FieldSize;
};

export function Textarea({ size = 'md', className, ...rest }: TextareaProps) {
  const a11y = useControlA11y(rest);
  return (
    <textarea
      {...rest}
      {...a11y}
      className={cx(
        CONTROL,
        'min-h-[84px] resize-y py-2.5',
        size === 'sm' && 'text-label',
        className,
      )}
    />
  );
}
