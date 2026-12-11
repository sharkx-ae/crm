'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '../ui/icons.tsx';

export function ReadonlyBar() {
  const t = useTranslations('inbox.thread');
  return (
    <div className="flex flex-none items-center gap-2 border-role-line border-t bg-role-page px-4 py-2.5 text-label text-role-ink-muted">
      <Icon name="lock" size="sm" />
      <span>{t('readOnly')}</span>
    </div>
  );
}
