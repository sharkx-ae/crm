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
  /** Unread chats for the active number chip (or all numbers). */
  unreadCount: number;
  onChange: (tab: InboxTab) => void;
}) {
  const t = useTranslations('inbox.tabs');
  return (
    <Tabs value={tab} onValueChange={(v) => onChange(v as InboxTab)} variant="underline">
      <TabsList label={t('label')} className="gap-4 px-4 rail:px-5">
        <TabsTrigger value="unread" count={unreadCount}>
          {t('unread')}
        </TabsTrigger>
        <TabsTrigger value="all">{t('all')}</TabsTrigger>
        <TabsTrigger value="recent">{t('recent')}</TabsTrigger>
        <TabsTrigger value="starred">{t('starred')}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
