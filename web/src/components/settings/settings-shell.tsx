'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect } from 'react';
import { Button } from '../ui/button.tsx';

/** The header every settings page shares: title, one sentence of help, and at most one action at the end. */
export function SettingsHeader({
  title,
  help,
  action,
}: {
  title: string;
  help: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-heading text-section text-role-ink">{title}</h2>
        <p className="mt-1 text-label text-role-ink-muted">{help}</p>
      </div>
      {action ? <div className="flex flex-none items-center gap-2">{action}</div> : null}
    </header>
  );
}

/** A panel (radius 20) with its own heading and help line, used to group the fields of a form. */
export function SettingsPanel({
  title,
  help,
  children,
}: {
  title: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-card border border-role-line bg-role-panel p-4 rail:p-6">
      <h3 className="font-heading text-body text-role-ink">{title}</h3>
      {help ? <p className="mt-1 text-label text-role-ink-muted">{help}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/**
 * The bar at the bottom of a form with unsaved changes. It disappears when nothing differs from what is saved. The
 * Save button submits the form named by `formId`; Discard puts the saved values back. Closing or reloading the tab with
 * unsaved changes asks once (the browser's own prompt).
 */
export function SaveBar({
  dirty,
  pending,
  formId,
  onDiscard,
  disabled = false,
}: {
  dirty: boolean;
  pending: boolean;
  formId: string;
  onDiscard: () => void;
  /** Save is not possible yet (a field is invalid). */
  disabled?: boolean;
}) {
  const t = useTranslations('projects.settings');

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!dirty) return null;
  return (
    <section
      aria-label={t('unsaved')}
      className="sticky bottom-0 z-10 -mx-1 mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-role-line bg-role-raised px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-sx-md"
    >
      <p className="m-0 flex items-center gap-2 text-body text-role-ink">
        <span aria-hidden="true" className="block size-2 flex-none rounded-full bg-yan-rose" />
        {t('unsaved')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={onDiscard} disabled={pending}>
          {t('discard')}
        </Button>
        <Button variant="primary" type="submit" form={formId} loading={pending} disabled={disabled}>
          {t('save')}
        </Button>
      </div>
    </section>
  );
}
