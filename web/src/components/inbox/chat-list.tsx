'use client';

import { useTranslations } from 'next-intl';
import type { InboxChat, InboxTab } from '../../contracts/inbox.ts';
import { Button } from '../ui/button.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { ChatRow } from './chat-row.tsx';
import { EmptyTab, NoChatsEmpty, NoMatchEmpty } from './empty-states.tsx';

export function ChatList({
  chats,
  openId,
  tab,
  filtered,
  hasNumbers,
  loading,
  nextCursor,
  loadingMore,
  syncing = false,
  numberNames,
  onOpen,
  onToggleStar,
  onLoadMore,
  onClearFilters,
}: {
  chats: readonly InboxChat[];
  openId: string | null;
  tab: InboxTab;
  /** True when a search or a chosen number is narrowing the list. */
  filtered: boolean;
  hasNumbers: boolean;
  /** Waiting for a snapshot after a tab, number or search change — never show a false empty state. */
  loading?: boolean;
  nextCursor: string | null;
  loadingMore: boolean;
  /** A number is still importing its history: more chats are on the way, so show skeleton rows. */
  syncing?: boolean;
  /** Number id → its name, to say on each row which number the chat is on. Absent while one number is chosen. */
  numberNames?: ReadonlyMap<string, string> | undefined;
  onOpen: (conversationId: string) => void;
  onToggleStar: (conversationId: string, starred: boolean) => void;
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
          <Skeleton key={i} className="h-16 w-full rounded-field" />
        ))}
      </div>
    );
  }

  if (chats.length === 0) {
    if (syncing && !filtered && tab === 'all')
      return <SyncRows rows={6} label={t('sync.loadingChats')} />;
    if (filtered) return <NoMatchEmpty onClear={onClearFilters} />;
    if (tab !== 'all') return <EmptyTab tab={tab} />;
    return <NoChatsEmpty />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2.5">
        {chats.map((chat) => (
          <ChatRow
            key={chat.conversationId}
            chat={chat}
            current={chat.conversationId === openId}
            via={numberNames?.get(chat.numberId)}
            onOpen={onOpen}
            onToggleStar={onToggleStar}
          />
        ))}
        {syncing && !nextCursor ? (
          <li aria-hidden="true">
            <SyncRows rows={3} />
          </li>
        ) : null}
      </ul>
      {nextCursor ? (
        <div className="flex-none border-role-line border-t px-4 py-2">
          <Button size="sm" loading={loadingMore} onClick={onLoadMore} className="w-full">
            {t('list.loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Rows that look like chats but are still arriving (history import). */
function SyncRows({ rows, label }: { rows: number; label?: string }) {
  return (
    <div
      {...(label ? { role: 'status', 'aria-busy': true } : {})}
      className="flex min-h-0 flex-col gap-1 px-4 py-2"
    >
      {label ? <span className="sr-only">{label}</span> : null}
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <div key={i} className="flex items-center gap-3 py-2">
          <Skeleton className="size-11 flex-none rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
