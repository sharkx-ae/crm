'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef } from 'react';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { groupByDay } from '../../lib/inbox/thread-days.ts';
import { useProject } from '../shell/project-context.tsx';
import { Button } from '../ui/button.tsx';
import { DaySeparator } from './day-separator.tsx';
import { MessageBubble } from './message-bubble.tsx';

export function MessageList({
  messages,
  contactName,
  nextCursor,
  loadingEarlier,
  onLoadEarlier,
  onBottomVisible,
  onNearBottomChange,
  onRetry,
}: {
  messages: readonly WaChatMessage[];
  contactName: string;
  nextCursor: string | null;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  /** Bottom sentinel entered the viewport (for mark-read). */
  onBottomVisible: (visible: boolean) => void;
  /** Whether the scroll position is stuck to the bottom (for live append). */
  onNearBottomChange: (near: boolean) => void;
  /** R8: retry a failed staff reply; absent for client users. */
  onRetry?: ((messageId: string) => void) | undefined;
}) {
  const t = useTranslations('inbox.thread');
  const { timezone } = useProject();
  const scroller = useRef<HTMLDivElement>(null);
  const topSentinel = useRef<HTMLDivElement>(null);
  const bottomSentinel = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const prevLen = useRef(messages.length);
  const nearBottom = useRef(true);
  const loadingEarlierRef = useRef(loadingEarlier);
  loadingEarlierRef.current = loadingEarlier;
  const loadEarlierRef = useRef(onLoadEarlier);
  loadEarlierRef.current = onLoadEarlier;

  const groups = useMemo(() => groupByDay(messages, timezone), [messages, timezone]);

  // Scroll anchoring when older pages prepend.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !anchor.current) return;
    if (messages.length > prevLen.current) {
      const delta = el.scrollHeight - anchor.current.height;
      if (delta > 0 && messages[0] && anchor.current.top < 80) {
        el.scrollTop = anchor.current.top + delta;
      }
    }
    prevLen.current = messages.length;
    anchor.current = null;
  }, [messages]);

  // Stick to bottom on live append when already near the bottom.
  // prefers-reduced-motion: instant jump only (never smooth).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (nearBottom.current && messages.length > 0) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
    }
  }, [messages.length]);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const top = topSentinel.current;
    const bottom = bottomSentinel.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          // Refs keep this observer stable across loadingEarlier toggles (avoids a busy-button loop).
          if (
            entry.target === top &&
            entry.isIntersecting &&
            nextCursor &&
            !loadingEarlierRef.current
          ) {
            anchor.current = { height: root.scrollHeight, top: root.scrollTop };
            loadEarlierRef.current();
          }
          if (entry.target === bottom) {
            onBottomVisible(entry.isIntersecting);
            nearBottom.current = entry.isIntersecting;
            onNearBottomChange(entry.isIntersecting);
          }
        }
      },
      { root, threshold: 0 },
    );
    if (top) io.observe(top);
    if (bottom) io.observe(bottom);
    return () => io.disconnect();
  }, [nextCursor, onBottomVisible, onNearBottomChange]);

  return (
    <section
      ref={scroller}
      aria-label={t('region', { name: contactName })}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-role-page/60 px-4 py-4 rail:px-6"
      onScroll={() => {
        const el = scroller.current;
        if (!el) return;
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
        const near = dist < 48;
        if (near !== nearBottom.current) {
          nearBottom.current = near;
          onNearBottomChange(near);
        }
      }}
    >
      <div ref={topSentinel} className="h-px w-full flex-none" aria-hidden="true" />
      <div className="mb-2 flex justify-center">
        {nextCursor ? (
          <Button size="sm" loading={loadingEarlier} onClick={onLoadEarlier}>
            {t('loadEarlier')}
          </Button>
        ) : messages.length > 0 ? (
          <span className="text-label text-role-ink-muted">{t('start')}</span>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        {groups.map((group) => (
          <div key={group.dayKey} className="flex flex-col gap-2">
            <DaySeparator sampleTs={group.sampleTs} />
            {group.messages.map((m) => (
              <MessageBubble key={m.id} message={m} onRetry={onRetry} />
            ))}
          </div>
        ))}
      </div>
      <div ref={bottomSentinel} className="h-px w-full flex-none" aria-hidden="true" />
    </section>
  );
}
