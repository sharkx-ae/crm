import { useTranslations } from 'next-intl';
import { Icon } from '../ui/icons.tsx';

export function ReadonlyBar() {
  const t = useTranslations('inbox.thread');
  return (
    <div className="flex flex-none items-center gap-2 border-role-line border-t px-4 py-3 text-label text-role-ink-muted">
      <Icon name="lock" size="sm" />
      <span>{t('readOnly')}</span>
    </div>
  );
}
