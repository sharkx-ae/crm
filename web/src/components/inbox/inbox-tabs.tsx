'use client';

import { useTranslations } from 'next-intl';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';

export function InboxTabs({
  tab,
  unreadCount,
  onChange,
}: {
  tab: 'all' | 'unread';
  /** Unread chats for the active number chip (or all numbers). */
  unreadCount: number;
  onChange: (tab: 'all' | 'unread') => void;
}) {
  const t = useTranslations('inbox.tabs');
  return (
    <Tabs value={tab} onValueChange={(v) => onChange(v as 'all' | 'unread')} variant="underline">
      <TabsList label={t('label')} className="px-4 rail:px-5">
        <TabsTrigger value="unread" count={unreadCount}>
          {t('unread')}
        </TabsTrigger>
        <TabsTrigger value="all">{t('all')}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
