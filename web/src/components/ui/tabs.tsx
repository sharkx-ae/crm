'use client';

import { Tabs as RadixTabs } from 'radix-ui';
import { createContext, type ReactNode, useContext } from 'react';
import { cx } from '../../lib/cx.ts';

// Tabs here are the list and its triggers. The URL drives which content shows (filters, the open tab and the page
// size live in the address so a refresh keeps them), so the page passes `value` from the URL and navigates in
// `onValueChange`. Wrap the content in <TabsPanel value={...}> so each trigger points at a real panel.
// Activation is manual: arrow keys move focus, Enter, Space or a click activates. A change is a server round trip,
// so it must not fire on every arrow press, nor twice for one click (mouse-down, then focus) while the URL catches up.
export type TabsVariant = 'underline' | 'ribbon' | 'cards';
const VariantContext = createContext<TabsVariant>('underline');

export function Tabs({
  value,
  onValueChange,
  variant = 'underline',
  children,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  /** `underline` for settings and filters; `ribbon` or `cards` for the Leads state tabs (figure, label and colour key). */
  variant?: TabsVariant;
  children: ReactNode;
  className?: string;
}) {
  return (
    <VariantContext.Provider value={variant}>
      <RadixTabs.Root
        value={value}
        onValueChange={onValueChange}
        activationMode="manual"
        className={className}
      >
        {children}
      </RadixTabs.Root>
    </VariantContext.Provider>
  );
}

const LIST: Record<TabsVariant, string> = {
  underline: 'flex gap-6 overflow-x-auto overflow-y-hidden border-sx-border border-b',
  ribbon: 'flex flex-none overflow-x-auto overflow-y-hidden border-sx-border border-b',
  // Separate stat cards: two across on a phone, then one row of equal cards.
  cards: 'grid flex-none grid-cols-2 gap-3 rail:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]',
};

export function TabsList({
  label,
  children,
  className,
}: {
  /** Accessible name of the tab list ("Lead status", "Settings"). */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const variant = useContext(VariantContext);
  return (
    <RadixTabs.List aria-label={label} className={cx(LIST[variant], className)}>
      {children}
    </RadixTabs.List>
  );
}

// The ring is drawn inside the trigger: the list scrolls sideways, which would clip an outside ring.
const RING =
  'focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-sx-red cursor-pointer';
const TRIGGER: Record<TabsVariant, string> = {
  underline:
    '-mb-px flex items-baseline gap-1.5 whitespace-nowrap border-transparent border-b-2 py-2.5 font-label text-sx-muted transition-colors duration-150 hover:text-sx-black data-[state=active]:border-sx-red data-[state=active]:font-heading data-[state=active]:text-sx-black',
  ribbon:
    'group -mb-px flex min-w-[96px] shrink-0 grow flex-col border-transparent border-b-[3px] px-4 pt-3.5 pb-3 text-start transition-colors duration-150 hover:bg-sx-page data-[state=active]:border-sx-red not-first:border-s not-first:border-s-sx-border rail:min-w-[116px] rail:px-6',
  cards:
    'group flex min-w-0 flex-col gap-1.5 rounded-card border border-sx-border border-t-[3px] bg-sx-paper px-4 pt-3.5 pb-4 text-start shadow-sx transition-[border-color,background-color,box-shadow] duration-150 hover:bg-sx-page data-[state=active]:border-sx-red data-[state=active]:shadow-[inset_0_0_0_1px_var(--color-sx-red)]',
};

// A stat card's accent (its top edge and its figure): shades of the brand red, ink for the neutral ones.
const ACCENT: Record<TabKeyTone | 'none', string> = {
  none: 'border-t-sx-black text-sx-black',
  new: 'border-t-sx-red-deep text-sx-red-deep',
  mql: 'border-t-sx-red-strong text-sx-red-strong',
  sql: 'border-t-sx-red text-sx-red',
  nq: 'border-t-sx-black text-sx-black',
};

// The colour key of a ribbon tab: the same four states as the chips and the state bar.
export type TabKeyTone = 'new' | 'mql' | 'sql' | 'nq';
const KEY: Record<TabKeyTone, string> = {
  new: 'bg-sx-paper shadow-[inset_0_0_0_1.5px_var(--color-sx-faint)]',
  mql: 'bg-sx-red-mid',
  sql: 'bg-sx-red',
  nq: 'bg-sx-black',
};

export function TabsTrigger({
  value,
  count,
  keyTone,
  hot = false,
  children,
}: {
  value: string;
  /** A number beside the label (underline) or the big figure above it (ribbon). Format it before passing. */
  count?: ReactNode;
  /** Ribbon only: the colour key dot before the label. */
  keyTone?: TabKeyTone;
  /** Ribbon only: the figure turns red (something is waiting). */
  hot?: boolean;
  children: ReactNode;
}) {
  const variant = useContext(VariantContext);
  const hasCount = count !== undefined && count !== null;
  return (
    <RadixTabs.Trigger
      value={value}
      className={cx(
        RING,
        TRIGGER[variant],
        variant === 'cards' && ACCENT[keyTone ?? 'none'].split(' ')[0],
      )}
    >
      {variant === 'cards' ? (
        <>
          <span className="whitespace-nowrap font-label text-label uppercase tracking-wide text-sx-muted">
            {children}
          </span>
          {hasCount ? (
            <span
              className={cx(
                'font-heading text-hero leading-none tabular-nums',
                ACCENT[keyTone ?? 'none'].split(' ')[1],
              )}
            >
              {count}
            </span>
          ) : null}
        </>
      ) : variant === 'ribbon' ? (
        <>
          {hasCount ? (
            <span
              className={cx(
                'font-heading text-figure leading-tight tabular-nums',
                hot && 'text-sx-red',
              )}
            >
              {count}
            </span>
          ) : null}
          <span className="flex items-center gap-1.5 whitespace-nowrap font-label text-label text-sx-muted group-data-[state=active]:text-sx-black">
            {keyTone ? (
              <span
                aria-hidden="true"
                className={cx('size-2 flex-none rounded-full', KEY[keyTone])}
              />
            ) : null}
            {children}
          </span>
        </>
      ) : (
        <>
          <span>{children}</span>
          {hasCount ? (
            <span className="font-body text-label text-sx-muted tabular-nums">{count}</span>
          ) : null}
        </>
      )}
    </RadixTabs.Trigger>
  );
}

/**
 * The content for one tab. Only the active panel is mounted.
 * Radix makes a panel a tab stop (`tabIndex=0`). Ours hold their own focusable controls (tables, forms), so the panel
 * itself would be an extra stop with a browser-default outline instead of the brand ring: it stays out of the tab order.
 */
export function TabsPanel({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <RadixTabs.Content value={value} tabIndex={-1} className={className}>
      {children}
    </RadixTabs.Content>
  );
}
