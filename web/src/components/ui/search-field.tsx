import { cx } from '../../lib/cx.ts';
import { Icon } from './icons.tsx';

/**
 * The search box of a toolbar (mockup `.search`): 36px high, grows between 200 and 340px. The input draws no outline of
 * its own; the whole box gets the brand's 3px red ring on keyboard focus. The label is for screen readers.
 */
export function SearchField({
  label,
  placeholder,
  value,
  onChange,
  size = 'md',
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** `lg` is 44px high and fills its container (the inbox); `md` keeps the toolbar's width band. */
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <label
      // Anywhere in the box puts the caret in the input (the box is taller than the line of text).
      onMouseDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        e.preventDefault();
        e.currentTarget.querySelector('input')?.focus();
      }}
      className={cx(
        // Full width on a phone (no forced 200px floor that shoves filters alone onto the next row); desktop keeps the mockup band.
        'flex min-w-0 w-full max-w-none cursor-text flex-1 items-center gap-2.5 rounded-field border border-role-line-strong bg-role-panel ps-3 pe-3 text-role-ink-muted transition-colors duration-150 focus-within:border-role-ink hover:border-role-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-role-accent',
        size === 'lg' ? 'h-11' : 'h-9 rail:min-w-[200px] rail:max-w-[340px]',
        className,
      )}
    >
      <Icon name="search" size="sm" />
      <span className="sr-only">{label}</span>
      {/* The hint is drawn by us, over an input whose own placeholder is transparent: a click always lands in the input
          and the caret always starts at the beginning, whatever the browser does with placeholder text. */}
      <span className="relative flex h-full min-w-0 flex-1 items-center">
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className="peer h-full w-full min-w-0 border-0 bg-transparent text-role-ink outline-none placeholder:text-transparent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-0 flex items-center truncate text-role-ink-muted peer-not-placeholder-shown:hidden"
        >
          {placeholder}
        </span>
      </span>
    </label>
  );
}
