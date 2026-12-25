'use client';

import { useTranslations } from 'next-intl';
import type { InboxTab } from '../../contracts/inbox.ts';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';

export function InboxTabs({
  tab,
  unreadCount,
  onChange,
}: {
  tab: InboxTab;
  /** Unread chats for the chosen number (or all numbers). */
  unreadCount: number;
  onChange: (tab: InboxTab) => void;
}) {
  const t = useTranslations('inbox.tabs');
  return (
    <Tabs value={tab} onValueChange={(v) => onChange(v as InboxTab)} variant="segmented">
      <TabsList label={t('label')}>
        <TabsTrigger value="unread" count={unreadCount > 99 ? '99+' : unreadCount}>
          {t('unread')}
        </TabsTrigger>
        <TabsTrigger value="all">{t('all')}</TabsTrigger>
        <TabsTrigger value="recent">{t('recent')}</TabsTrigger>
        <TabsTrigger value="starred">{t('starred')}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
