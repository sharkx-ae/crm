// Shared class strings for the auth screens (YAN CRM, R3): fields 40px high with radius 14, buttons radius 14,
// placeholders in ink-muted, one Spectrum primary button per view with a Deep Void label (R3 D3), 3px focus ring.
// The forms sit in the form column of the split-screen layout, so they carry no card of their own; full-page status
// screens add one (fullPageCardClass). Logical utilities only (ps-/pe-/ms-/me-/start-/text-start).
const focus = 'focus-ring';

export const inputClass = `block h-10 w-full rounded-field border border-role-line-strong bg-role-panel ps-3 pe-3 text-body text-role-ink placeholder:text-role-ink-muted aria-invalid:border-role-danger ${focus}`;

export const primaryButtonClass = `inline-flex h-[38px] w-full cursor-pointer items-center justify-center rounded-btn border border-transparent bg-spectrum ps-4 pe-4 font-semibold text-body text-role-on-accent no-underline hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 ${focus}`;

export const secondaryButtonClass = `inline-flex h-[38px] w-full cursor-pointer items-center justify-center rounded-btn border border-role-ink bg-role-panel ps-4 pe-4 font-label text-body text-role-ink no-underline hover:bg-role-hover disabled:cursor-not-allowed disabled:opacity-45 ${focus}`;

export const linkClass = `inline-flex min-h-10 cursor-pointer items-center rounded-field font-label text-role-accent hover:underline ${focus}`;

export const labelClass = 'mb-1.5 block font-label text-label text-role-ink';

export const errorTextClass = 'mt-1.5 flex items-start gap-1.5 font-label text-label text-role-ink';

/** An auth form or panel inside the split-screen layout's form column. */
export const cardClass = 'w-full text-start';

/**
 * The auth form rhythm (mockup `.auth .box`): one flex column with a 20px gap between the heading block, the fields,
 * the button and the links row. Use this instead of `space-y-*`: a child with its own margin (a fieldset has `m-0`)
 * cancels a sibling-margin rhythm, and the code boxes ended up touching the button.
 */
export const authFormClass = 'flex w-full flex-col gap-5 text-start';

/** A status panel shown on its own page (not-found outside the app): the brand card. */
export const fullPageCardClass =
  'w-full rounded-card border border-role-line bg-role-panel p-6 shadow-sx sm:p-8';
