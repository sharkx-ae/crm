'use client';

import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from 'react';
import type { InboxChatsPage, InboxSummary, InboxThreadPage } from '../../contracts/inbox.ts';
import { markChatAsLead, setChatStar } from '../../lib/actions/inbox.ts';
import { cx } from '../../lib/cx.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import type { InboxPollResponse } from '../../lib/inbox/poll-schema.ts';
import { eventsSource } from '../../lib/inbox/signal.ts';
import { inboxReducer, inboxViewKey, initialInboxState } from '../../lib/inbox/store.ts';
import { type InboxUrlState, inboxSearch } from '../../lib/inbox/url.ts';
import { useInboxPoll } from '../../lib/inbox/use-inbox-poll.ts';
import { RefreshPauseProvider, useRefreshPaused } from '../leads/refresh-pause.tsx';
import { useToast } from '../ui/toast.tsx';
import { ChatList } from './chat-list.tsx';
import { ChatSearch } from './chat-search.tsx';
import { DeleteChatDialog } from './delete-chat-dialog.tsx';
import { NoNumberEmpty, SelectChatEmpty } from './empty-states.tsx';
import { InboxBanners } from './inbox-banners.tsx';
import { InboxTabs } from './inbox-tabs.tsx';
import { NumberMenu, numberName } from './number-menu.tsx';
import { SyncBar } from './sync-bar.tsx';
import { ThreadPane } from './thread-pane.tsx';
import { ThreadSkeleton } from './thread-skeleton.tsx';

const PANEL =
  'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-role-line bg-role-panel shadow-sx';

type Initial = {
  projectId: string;
  /** Staff only (`contact.delete`): shows Delete chat in the chat header. */
  canDeleteChat?: boolean;
  /** R8: may reply (`whatsapp.send`). */
  canSend?: boolean;
  url: InboxUrlState;
  summary: InboxSummary;
  chats: InboxChatsPage;
  thread: InboxThreadPage | null;
  threadMissing: boolean;
  servedAt: string;
};

/**
 * Client shell for the inbox: store, 5 s poll, list / thread / details, stacked views under 1100.
 * No auto-select. Search `q` lives here only — never in the URL.
 */
export function InboxWorkspace(props: Initial) {
  return (
    <RefreshPauseProvider>
      <Workspace {...props} />
    </RefreshPauseProvider>
  );
}

function isSearchTooBroad(json: unknown): boolean {
  if (!json || typeof json !== 'object' || !('error' in json)) return false;
  const err = (json as { error?: { details?: { issues?: { code?: string }[] } } }).error;
  return Boolean(err?.details?.issues?.some((i) => i.code === 'search_too_broad'));
}

function Workspace({
  projectId,
  canDeleteChat = false,
  canSend = false,
  url,
  summary,
  chats,
  thread,
  threadMissing,
  servedAt,
}: Initial) {
  const t = useTranslations('inbox');
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const heldByDialog = useRefreshPaused();
  const [pollFailing, setPollFailing] = useState(false);
  const [searchBroad, setSearchBroad] = useState(false);
  const failCount = useRef(0);
  /** Once "load earlier" hits a null cursor, polls must not resurrect the Load earlier button. */
  const threadStartReached = useRef(false);
  const [chatsCursor, setChatsCursor] = useState<string | null>(chats.nextCursor);
  const [messagesCursor, setMessagesCursor] = useState<string | null>(thread?.nextCursor ?? null);
  const [loadingMoreChats, setLoadingMoreChats] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [rail, setRail] = useState(true);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const deleteTrigger = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const listReturnRef = useRef<HTMLElement | null>(null);

  const [state, dispatch] = useReducer(inboxReducer, undefined, () =>
    inboxReducer(
      {
        ...initialInboxState,
        tab: url.tab,
        numberId: url.numberId,
        openId: url.conversationId,
        viewKey: inboxViewKey(url.tab, url.numberId, ''),
      },
      {
        type: 'snapshot',
        forView: inboxViewKey(url.tab, url.numberId, ''),
        payload: {
          servedAt,
          summary,
          chats,
          ...(thread ? { thread } : {}),
          ...(threadMissing ? { threadGone: true } : {}),
        },
      },
    ),
  );

  useEffect(() => {
    const mqRail = window.matchMedia('(min-width: 900px)');
    const sync = () => setRail(mqRail.matches);
    sync();
    mqRail.addEventListener('change', sync);
    return () => {
      mqRail.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => {
    threadStartReached.current = false;
    dispatch({
      type: 'view',
      tab: url.tab,
      numberId: url.numberId,
      openId: url.conversationId,
    });
  }, [url.tab, url.numberId, url.conversationId]);

  const adoptThreadCursor = useCallback((next: string | null) => {
    if (threadStartReached.current) return;
    setMessagesCursor(next);
  }, []);

  // Plan §12.2: after router.replace, the server re-render replaces the store snapshot.
  // `q` is client-only — the RSC list ignores it, so under search keep the filtered chats
  // and still apply the open-thread payload (click-to-open / ?c= must not leave an empty pane).
  useEffect(() => {
    const forView = inboxViewKey(url.tab, url.numberId, state.q);
    if (state.q) {
      if (!thread && !threadMissing) return;
      dispatch({
        type: 'snapshot',
        forView,
        payload: {
          servedAt,
          ...(thread ? { thread } : {}),
          ...(threadMissing ? { threadGone: true } : {}),
        },
      });
      if (thread) adoptThreadCursor(thread.nextCursor);
      return;
    }
    dispatch({
      type: 'snapshot',
      forView,
      payload: {
        servedAt,
        summary,
        chats,
        ...(thread ? { thread } : {}),
        ...(threadMissing ? { threadGone: true } : {}),
      },
    });
    setChatsCursor(chats.nextCursor);
    if (thread) adoptThreadCursor(thread.nextCursor);
  }, [
    servedAt,
    summary,
    chats,
    thread,
    threadMissing,
    url.tab,
    url.numberId,
    state.q,
    adoptThreadCursor,
  ]);

  useEffect(() => {
    if (url.conversationId && !url.details) headingRef.current?.focus();
  }, [url.conversationId, url.details]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: fires when the server marks the chat gone
  useEffect(() => {
    if (!threadMissing && !state.threadGone) return;
    toast(t('error.gone'), { tone: 'error' });
    start(() =>
      router.replace(`${pathname}${inboxSearch(url, { conversationId: null })}`, {
        scroll: false,
      }),
    );
  }, [threadMissing, state.threadGone]);

  const go = useCallback(
    (change: Partial<InboxUrlState>, mode: 'replace' | 'push' = 'replace') => {
      const href = `${pathname}${inboxSearch(url, change)}`;
      start(() => {
        if (mode === 'push') router.push(href, { scroll: false });
        else router.replace(href, { scroll: false });
      });
    },
    [pathname, router, url],
  );

  const pollViewRef = useRef(state.viewKey);

  const body = useCallback(() => {
    const parts: Array<'summary' | 'chats' | 'thread'> = ['summary', 'chats'];
    if (state.openId) parts.push('thread');
    pollViewRef.current = inboxViewKey(state.tab, state.numberId, state.q);
    return {
      parts,
      tab: state.tab,
      ...(state.numberId ? { numberId: state.numberId } : {}),
      ...(state.q ? { q: state.q } : {}),
      ...(state.openId ? { conversationId: state.openId } : {}),
    };
  }, [state.tab, state.numberId, state.q, state.openId]);

  const paused = useCallback(() => pending || heldByDialog, [pending, heldByDialog]);

  const post = useCallback(
    async (payload: unknown, signal: AbortSignal) => {
      const res = await fetch(`/api/projects/${projectId}/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      const retryAfterSec =
        typeof json === 'object' &&
        json &&
        'error' in json &&
        typeof (json as { error?: { retryAfterSec?: unknown } }).error?.retryAfterSec === 'number'
          ? (json as { error: { retryAfterSec: number } }).error.retryAfterSec
          : undefined;
      return { status: res.status, retryAfterSec, json: async () => json };
    },
    [projectId],
  );

  const applyPoll = useCallback(
    (data: unknown, forView: string, status: number) => {
      if (status >= 400) {
        if (isSearchTooBroad(data)) setSearchBroad(true);
        return;
      }
      if (!data || typeof data !== 'object') {
        failCount.current += 1;
        if (failCount.current >= 3) setPollFailing(true);
        return;
      }
      const payload = data as InboxPollResponse;
      failCount.current = 0;
      setPollFailing(false);
      setSearchBroad(false);
      if (payload.chats) setChatsCursor(payload.chats.nextCursor);
      if (payload.thread) adoptThreadCursor(payload.thread.nextCursor);
      dispatch({ type: 'snapshot', payload, forView });
    },
    [adoptThreadCursor],
  );

  const onData = useCallback(
    (data: unknown) => {
      applyPoll(data, pollViewRef.current, 200);
    },
    [applyPoll],
  );

  const source = useMemo(() => eventsSource(), []);
  useInboxPoll({ projectId, body, paused, post, onData, source });

  // R8: after a reply is accepted, fetch the thread now instead of waiting for the next poll.
  const refreshThread = useCallback(() => {
    if (!state.openId) return;
    const forView = state.viewKey;
    void post(
      {
        parts: ['summary', 'chats', 'thread'],
        tab: state.tab,
        ...(state.numberId ? { numberId: state.numberId } : {}),
        ...(state.q ? { q: state.q } : {}),
        conversationId: state.openId,
      },
      new AbortController().signal,
    ).then(async (res) => {
      applyPoll(await res.json(), forView, res.status);
    });
  }, [state.openId, state.viewKey, state.tab, state.numberId, state.q, post, applyPoll]);

  // Open-chat: fetch the thread immediately (RSC can lag under load; search skips the full list snapshot).
  const openFetchRef = useRef<string | null>(null);
  useEffect(() => {
    if (!state.openId || state.messages.length > 0) {
      if (!state.openId) openFetchRef.current = null;
      return;
    }
    if (openFetchRef.current === state.openId) return;
    openFetchRef.current = state.openId;
    const forView = state.viewKey;
    const openId = state.openId;
    void post(
      {
        parts: ['thread'],
        tab: state.tab,
        ...(state.numberId ? { numberId: state.numberId } : {}),
        ...(state.q ? { q: state.q } : {}),
        conversationId: openId,
      },
      new AbortController().signal,
    ).then(async (res) => {
      applyPoll(await res.json(), forView, res.status);
    });
  }, [
    state.openId,
    state.messages.length,
    state.viewKey,
    state.tab,
    state.numberId,
    state.q,
    post,
    applyPoll,
  ]);

  // When the list filter changes while a search is active, the RSC cannot refill — poll once per viewKey.
  const searchFetchRef = useRef<string | null>(null);
  useEffect(() => {
    if (!state.listLoading || !state.q) {
      if (!state.listLoading) searchFetchRef.current = null;
      return;
    }
    if (searchFetchRef.current === state.viewKey) return;
    searchFetchRef.current = state.viewKey;
    const forView = state.viewKey;
    const parts: Array<'summary' | 'chats' | 'thread'> = ['summary', 'chats'];
    if (state.openId) parts.push('thread');
    void post(
      {
        parts,
        tab: state.tab,
        ...(state.numberId ? { numberId: state.numberId } : {}),
        q: state.q,
        ...(state.openId ? { conversationId: state.openId } : {}),
      },
      new AbortController().signal,
    ).then(async (res) => {
      applyPoll(await res.json(), forView, res.status);
    });
  }, [
    state.listLoading,
    state.viewKey,
    state.q,
    state.tab,
    state.numberId,
    state.openId,
    post,
    applyPoll,
  ]);

  const setQ = useCallback(
    (q: string) => {
      setSearchBroad(false);
      const forView = inboxViewKey(state.tab, state.numberId, q);
      dispatch({ type: 'view', q });
      if (!q) return; // clearing: RSC snapshot effect refills when q becomes ''.
      const parts: Array<'chats' | 'thread'> = state.openId ? ['chats', 'thread'] : ['chats'];
      void post(
        {
          parts,
          tab: state.tab,
          ...(state.numberId ? { numberId: state.numberId } : {}),
          q,
          ...(state.openId ? { conversationId: state.openId } : {}),
        },
        new AbortController().signal,
      ).then(async (res) => {
        applyPoll(await res.json(), forView, res.status);
      });
    },
    [post, applyPoll, state.tab, state.numberId, state.openId],
  );

  const loadMoreChats = useCallback(async () => {
    if (!chatsCursor || loadingMoreChats) return;
    setLoadingMoreChats(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/inbox/more`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'chats',
          cursor: chatsCursor,
          tab: state.tab,
          ...(state.numberId ? { numberId: state.numberId } : {}),
          ...(state.q ? { q: state.q } : {}),
        }),
        cache: 'no-store',
      });
      if (!res.ok) return;
      const payload = (await res.json()) as InboxPollResponse;
      if (!payload?.chats) return;
      setChatsCursor(payload.chats.nextCursor);
      dispatch({ type: 'older-chats', page: payload.chats });
    } finally {
      setLoadingMoreChats(false);
    }
  }, [chatsCursor, loadingMoreChats, projectId, state.tab, state.numberId, state.q]);

  const loadEarlierMessages = useCallback(async () => {
    if (!messagesCursor || !state.openId || loadingEarlier) return;
    setLoadingEarlier(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/inbox/more`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'messages',
          cursor: messagesCursor,
          conversationId: state.openId,
        }),
        cache: 'no-store',
      });
      if (!res.ok) return;
      const payload = (await res.json()) as InboxPollResponse;
      if (!payload?.thread) return;
      if (payload.thread.nextCursor === null) threadStartReached.current = true;
      setMessagesCursor(payload.thread.nextCursor);
      dispatch({ type: 'older-messages', page: payload.thread });
    } finally {
      setLoadingEarlier(false);
    }
  }, [messagesCursor, state.openId, loadingEarlier, projectId]);

  const toggleStar = useCallback(
    (conversationId: string, starred: boolean) => {
      dispatch({ type: 'star', conversationId, starred });
      void setChatStar({ projectId, conversationId, starred }).then((res) => {
        if (res.ok) return;
        dispatch({ type: 'star', conversationId, starred: !starred });
        toast(t('error.star'), { tone: 'error' });
      });
    },
    [projectId, t, toast],
  );

  // A chat becomes a lead only when a person marks it. The thread is fetched again so the qualification buttons appear.
  const markAsLead = useCallback(
    async (conversationId: string) => {
      const res = await markChatAsLead({ projectId, conversationId });
      if (!res.ok) {
        toast(t('error.markAsLead'), { tone: 'error' });
        return;
      }
      toast(t('toast.markedAsLead'));
      refreshThread();
    },
    [projectId, t, toast, refreshThread],
  );

  const numbers = state.summary?.numbers ?? summary.numbers;
  const unreadForTab =
    state.numberId == null
      ? (state.summary?.unreadChats ?? summary.unreadChats)
      : (numbers.find((n) => n.id === state.numberId)?.unreadChats ?? 0);
  const hasNumbers = numbers.length > 0;
  const importing = numbers.some(
    (n) =>
      n.syncState === 'syncing' &&
      n.syncPct < 100 &&
      (state.numberId === null || n.id === state.numberId),
  );
  const filtered = Boolean(state.q || state.numberId);
  const openChat =
    state.chats.find((c) => c.conversationId === state.openId) ?? thread?.chat ?? null;
  const openNumber = openChat ? (numbers.find((n) => n.id === openChat.numberId) ?? null) : null;

  // With several numbers in one list, each row says which one it is on.
  const numberNames =
    state.numberId === null && numbers.length > 1
      ? new Map(numbers.map((n) => [n.id, numberName(n)]))
      : undefined;

  const threadOpen = Boolean(url.conversationId);

  const showListPane = rail || !threadOpen;
  const showThreadPane = threadOpen || rail;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 rail:gap-4">
      <InboxBanners summary={state.summary ?? summary} projectId={projectId} />
      {pollFailing ? (
        <p className="text-label text-role-ink-muted" role="status">
          {t('error.refresh')}
        </p>
      ) : null}

      {!hasNumbers ? (
        <NoNumberEmpty projectId={projectId} />
      ) : (
        // The wrapper takes the free height of the screen; the two panels are pinned inside it, so a long chat list
        // scrolls in its own panel and never makes the page grow.
        <div className="relative min-h-[480px] flex-1">
          <div
            className={cx(
              'absolute inset-0 grid gap-4 grid-rows-[minmax(0,1fr)]',
              'grid-cols-1 rail:grid-cols-[340px_minmax(0,1fr)] wide:grid-cols-[400px_minmax(0,1fr)]',
            )}
          >
            {showListPane ? (
              <section aria-label={t('chats')} className={PANEL}>
                <div className="flex flex-none flex-col gap-3.5 px-4 pt-4 pb-3">
                  <h1 className="font-heading text-figure text-role-ink">{t('title')}</h1>
                  <ChatSearch
                    value={state.q}
                    onChange={setQ}
                    broad={searchBroad}
                    onClearBroad={() => {
                      setSearchBroad(false);
                      setQ('');
                    }}
                    beside={
                      <NumberMenu
                        numbers={numbers}
                        selectedId={state.numberId}
                        unreadAll={state.summary?.unreadChats ?? summary.unreadChats}
                        onSelect={(numberId) => go({ numberId, conversationId: null })}
                      />
                    }
                  />
                  <InboxTabs
                    tab={state.tab}
                    unreadCount={unreadForTab}
                    onChange={(tab) => go({ tab, conversationId: null })}
                  />
                </div>
                <SyncBar numbers={numbers} />
                <ChatList
                  chats={state.chats}
                  openId={state.openId}
                  tab={state.tab}
                  filtered={filtered}
                  hasNumbers={hasNumbers}
                  loading={state.listLoading}
                  nextCursor={chatsCursor}
                  loadingMore={loadingMoreChats}
                  syncing={importing}
                  numberNames={numberNames}
                  onToggleStar={toggleStar}
                  onOpen={(conversationId) => {
                    listReturnRef.current =
                      document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    go({ conversationId }, 'push');
                  }}
                  onLoadMore={() => void loadMoreChats()}
                  onClearFilters={() => {
                    setQ('');
                    go({ numberId: null });
                  }}
                />
              </section>
            ) : null}

            {showThreadPane ? (
              <section aria-label={t('conversation')} className={PANEL}>
                {openChat ? (
                  <ThreadPane
                    projectId={projectId}
                    chat={openChat}
                    messages={state.messages}
                    number={openNumber}
                    nextCursor={messagesCursor}
                    loadingEarlier={loadingEarlier}
                    showBack={!rail}
                    onBack={() => {
                      go({ conversationId: null }, 'replace');
                      queueMicrotask(() => listReturnRef.current?.focus());
                    }}
                    onLoadEarlier={() => void loadEarlierMessages()}
                    onMarkedRead={() =>
                      dispatch({ type: 'read', conversationId: openChat.conversationId })
                    }
                    headingRef={headingRef}
                    onToggleStar={toggleStar}
                    onMarkAsLead={markAsLead}
                    canSend={canSend}
                    onSent={refreshThread}
                    onDelete={
                      canDeleteChat
                        ? (trigger) => {
                            deleteTrigger.current = trigger;
                            setDeleting({
                              id: openChat.conversationId,
                              name: openChat.contactName?.trim() || openChat.contactPhoneDisplay,
                            });
                          }
                        : undefined
                    }
                  />
                ) : state.openId || url.conversationId ? (
                  <ThreadSkeleton label={t('thread.loading')} />
                ) : (
                  <div className="flex flex-1 items-center justify-center p-6">
                    <SelectChatEmpty />
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </div>
      )}
      {deleting ? (
        <DeleteChatDialog
          projectId={projectId}
          conversationId={deleting.id}
          name={deleting.name}
          returnFocusTo={deleteTrigger}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            dispatch({ type: 'removed', conversationId: deleting.id });
            setDeleting(null);
            go({ conversationId: null });
          }}
        />
      ) : null}
    </div>
  );
}
