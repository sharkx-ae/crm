'use client';

import { useTranslations } from 'next-intl';

/** Visually hidden live region for newly appended messages (not the scroll box). */
export function NewMessageAnnouncer({ count }: { count: number }) {
  const t = useTranslations('inbox.thread');
  return (
    <div className="sr-only" role="status" aria-live="polite">
      {count > 0 ? t('newMessages', { n: count }) : null}
    </div>
  );
}
