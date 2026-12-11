'use client';

import { Switch as RadixSwitch } from 'radix-ui';
import { cx } from '../../lib/cx.ts';

// An on/off toggle. `label` is the accessible name (there is no visible text inside the control).
// The thumb moves along `inset-inline-start`, so it mirrors in RTL without extra work.
export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled,
  id,
  className,
  size = 'md',
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** `sm` is the compact toggle for table rows. */
  size?: 'md' | 'sm';
}) {
  const sm = size === 'sm';
  return (
    <RadixSwitch.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={label}
      className={cx(
        'focus-ring relative flex-none cursor-pointer rounded-full bg-role-ink-faint transition-colors duration-150 data-[state=checked]:bg-role-accent disabled:cursor-not-allowed disabled:opacity-45',
        sm ? 'h-[18px] w-8' : 'h-6 w-10',
        className,
      )}
    >
      <RadixSwitch.Thumb
        className={cx(
          'absolute block rounded-full bg-yan-white transition-[inset-inline-start] duration-150 data-[state=checked]:bg-role-on-accent',
          sm
            ? 'start-[2px] top-[2px] size-[14px] data-[state=checked]:start-[16px]'
            : 'start-[3px] top-[3px] size-[18px] data-[state=checked]:start-[19px]',
        )}
      />
    </RadixSwitch.Root>
  );
}
