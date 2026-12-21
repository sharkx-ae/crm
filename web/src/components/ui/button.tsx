import { Slot } from 'radix-ui';
import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.ts';
import { Icon, type IconName } from './icons.tsx';

// The YAN CRM button (guide p18): radius 14, sentence case. ONE primary per view: the Spectrum gradient with a Deep Void
// label (white fails the contrast floor on the gradient, R3 D3). Everything else is secondary (1px outline) or ghost. The
// default is secondary so a forgotten prop never adds a second Spectrum button. `arrow` adds the forward arrow.
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

const BASE =
  'focus-ring inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap border font-semibold no-underline transition-[color,background-color,border-color,box-shadow,transform,filter] duration-200 ease-out active:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45';
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-spectrum text-role-on-accent hover:brightness-110',
  secondary: 'border-role-ink/45 bg-transparent text-role-ink hover:bg-role-hover',
  ghost: 'border-transparent bg-transparent text-role-ink hover:bg-role-hover',
  // Only the confirm button of a dialog that deletes something for good; never the screen's primary.
  danger: 'border-transparent bg-role-danger text-role-on-accent hover:brightness-110',
};
const SIZE: Record<ButtonSize, string> = {
  md: 'h-10 rounded-button px-5 text-body pointer-coarse:h-11',
  sm: 'h-8 rounded-button px-3.5 text-label pointer-coarse:h-11',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** A forward arrow after the label: use it where the action moves the person on (guide p18). */
  arrow?: boolean;
  /** Disables the button, marks it busy and swaps the icon for a spinner. The label stays. */
  loading?: boolean;
  /** Style the single child (a link) as a button instead of rendering a <button>. */
  asChild?: boolean;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  arrow = false,
  loading = false,
  asChild = false,
  className,
  type,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const classes = cx(BASE, VARIANT[variant], SIZE[size], className);
  const lead = loading ? (
    <Icon name="refresh" size="sm" className="animate-spin" />
  ) : icon ? (
    <Icon name={icon} size="sm" />
  ) : null;
  const off = disabled || loading;

  if (asChild) {
    // A link cannot be `disabled`; aria-disabled plus pointer-events keeps it inert.
    return (
      <Slot.Root
        className={classes}
        aria-disabled={off || undefined}
        aria-busy={loading || undefined}
        {...rest}
      >
        {lead}
        <Slot.Slottable>{children}</Slot.Slottable>
        {arrow ? <Icon name="arrow" size="sm" flip /> : null}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={off}
      aria-busy={loading || undefined}
      {...rest}
    >
      {lead}
      {children}
      {arrow ? <Icon name="arrow" size="sm" flip /> : null}
    </button>
  );
}

// A 40px icon-only button. The label is mandatory: it becomes the accessible name.
export function IconButton({
  label,
  icon,
  badgeDot = false,
  className,
  type,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & {
  label: string;
  icon: IconName;
  /** A small accent dot on the corner (unread, to fix). */
  badgeDot?: boolean;
}) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      className={cx(
        'focus-ring relative grid size-10 pointer-coarse:size-11 cursor-pointer place-items-center rounded-field text-role-ink transition-colors duration-150 hover:bg-role-hover disabled:cursor-default disabled:opacity-30',
        className,
      )}
      {...rest}
    >
      <Icon name={icon} />
      {badgeDot ? (
        <span
          aria-hidden="true"
          className="absolute end-2.5 top-[9px] box-content size-[9px] rounded-full border-2 border-role-panel bg-role-accent"
        />
      ) : null}
    </button>
  );
}
