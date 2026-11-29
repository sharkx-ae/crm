'use client';

import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import type { InboxChat, InboxNumber } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { markChatRead } from '../../lib/actions/inbox.ts';
import { ThreadNumberBanner } from './inbox-banners.tsx';
import { MessageList } from './message-list.tsx';
import { NewMessageAnnouncer } from './new-message-announcer.tsx';
import { ReadonlyBar } from './readonly-bar.tsx';
import { ThreadHeader } from './thread-header.tsx';

const MARK_DEBOUNCE_MS = 800;

export function ThreadPane({
  projectId,
  chat,
  messages,
  number,
  nextCursor,
  loadingEarlier,
  showBack,
  showDetailsButton,
  onBack,
  onDetails,
  onLoadEarlier,
  onMarkedRead,
  headingRef,
}: {
  projectId: string;
  chat: InboxChat;
  messages: readonly WaChatMessage[];
  number: InboxNumber | null;
  nextCursor: string | null;
  loadingEarlier: boolean;
  showBack: boolean;
  showDetailsButton: boolean;
  onBack: () => void;
  onDetails: () => void;
  onLoadEarlier: () => void;
  onMarkedRead: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const [bottomVisible, setBottomVisible] = useState(false);
  const [announce, setAnnounce] = useState(0);
  const prevIds = useRef(new Set(messages.map((m) => m.id)));
  /** In-flight mark-read keyed by conversation so a rapid A→B switch still marks B. */
  const markingIds = useRef(new Set<string>());
  const name = chat.contactName?.trim() || chat.contactPhoneDisplay;

  useEffect(() => {
    const prev = prevIds.current;
    let added = 0;
    for (const m of messages) {
      if (!prev.has(m.id)) added += 1;
    }
    const last = messages.at(-1);
    const prepended =
      messages.length > prev.size &&
      messages[0] &&
      !prev.has(messages[0].id) &&
      last !== undefined &&
      prev.has(last.id);
    if (added > 0 && !prepended) setAnnounce(added);
    prevIds.current = new Set(messages.map((m) => m.id));
  }, [messages]);

  // Mark-read (plan D4): thread visible + tab visible + bottom sentinel + unread > 0; debounce 800 ms.
  // Deep-link ?c= marks when the bottom is visible (same as a click open). Never from polling alone.
  useEffect(() => {
    if (chat.unreadCount <= 0 || !bottomVisible) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const newest = messages.at(-1);
    if (!newest) return;
    const conversationId = chat.conversationId;
    const handle = window.setTimeout(() => {
      if (markingIds.current.has(conversationId)) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      markingIds.current.add(conversationId);
      void markChatRead({
        projectId,
        conversationId,
        readUpTo: newest.ts,
      }).then((res) => {
        markingIds.current.delete(conversationId);
        if (res.ok) onMarkedRead();
      });
    }, MARK_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [bottomVisible, chat.conversationId, chat.unreadCount, messages, onMarkedRead, projectId]);

  const onBottomVisible = useCallback((v: boolean) => setBottomVisible(v), []);
  const onNearBottomChange = useCallback((_near: boolean) => {}, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ThreadHeader
        chat={chat}
        showBack={showBack}
        showDetails={showDetailsButton}
        onBack={onBack}
        onDetails={onDetails}
        headingRef={headingRef}
      />
      <ThreadNumberBanner number={number} projectId={projectId} />
      <NewMessageAnnouncer count={announce} />
      <MessageList
        messages={messages}
        contactName={name}
        nextCursor={nextCursor}
        loadingEarlier={loadingEarlier}
        onLoadEarlier={onLoadEarlier}
        onBottomVisible={onBottomVisible}
        onNearBottomChange={onNearBottomChange}
      />
      <ReadonlyBar />
    </div>
  );
}
