'use client';

import { useTranslations } from 'next-intl';
import { Link } from '../../lib/i18n/navigation.ts';
import { routePath } from '../../lib/nav/routes.ts';
import { Button } from '../ui/button.tsx';
import { EmptyState } from '../ui/empty-state.tsx';

/** No WhatsApp number on the project — the view's one primary red button. */
export function NoNumberEmpty({ projectId }: { projectId: string }) {
  const t = useTranslations('inbox.empty.noNumber');
  return (
    <EmptyState
      title={t('title')}
      body={t('body')}
      action={
        <Button variant="primary" asChild>
          <Link href={routePath('integrations', projectId)}>{t('cta')}</Link>
        </Button>
      }
    />
  );
}

export function NoChatsEmpty() {
  const t = useTranslations('inbox');
  return <EmptyState title={t('empty.noChats')} />;
}

export function EmptyTab({ tab }: { tab: 'unread' | 'recent' | 'starred' }) {
  const t = useTranslations('inbox');
  return <EmptyState title={t(`list.emptyTab.${tab}`)} />;
}

export function NoMatchEmpty({ onClear }: { onClear: () => void }) {
  const t = useTranslations('inbox');
  return (
    <EmptyState
      title={t('list.noMatch')}
      action={
        <Button size="sm" onClick={onClear}>
          {t('search.clear')}
        </Button>
      }
    />
  );
}

export function SelectChatEmpty() {
  const t = useTranslations('inbox');
  return <EmptyState title={t('thread.select')} />;
}
