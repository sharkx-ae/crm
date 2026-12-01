'use client';

import { useTranslations } from 'next-intl';
import type { InboxChat } from '../../contracts/inbox.ts';
import { Button } from '../ui/button.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { ChatRow } from './chat-row.tsx';
import { EmptyUnread, NoChatsEmpty, NoMatchEmpty } from './empty-states.tsx';

export function ChatList({
  chats,
  openId,
  tab,
  filtered,
  hasNumbers,
  loading,
  nextCursor,
  loadingMore,
  onOpen,
  onLoadMore,
  onClearFilters,
}: {
  chats: readonly InboxChat[];
  openId: string | null;
  tab: 'all' | 'unread';
  /** True when a search or number chip is narrowing the list. */
  filtered: boolean;
  hasNumbers: boolean;
  /** Waiting for a snapshot after a tab/chip/search change — never show a false empty state. */
  loading?: boolean;
  nextCursor: string | null;
  loadingMore: boolean;
  onOpen: (conversationId: string) => void;
  onLoadMore: () => void;
  onClearFilters: () => void;
}) {
  const t = useTranslations('inbox');

  if (!hasNumbers) return null;

  if (loading) {
    return (
      <div role="status" aria-busy="true" className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
        <span className="sr-only">{t('list.loading')}</span>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }

  if (chats.length === 0) {
    if (filtered) return <NoMatchEmpty onClear={onClearFilters} />;
    if (tab === 'unread') return <EmptyUnread />;
    return <NoChatsEmpty />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {chats.map((chat) => (
          <ChatRow
            key={chat.conversationId}
            chat={chat}
            current={chat.conversationId === openId}
            onOpen={onOpen}
          />
        ))}
      </ul>
      {nextCursor ? (
        <div className="flex-none border-sx-border border-t px-4 py-2">
          <Button size="sm" loading={loadingMore} onClick={onLoadMore} className="w-full">
            {t('list.loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
