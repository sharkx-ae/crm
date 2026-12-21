'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { WA_MAX_TEXT, WA_WINDOW_MS } from '../../contracts/whatsapp.ts';
import { sendWhatsAppMessage } from '../../lib/actions/inbox.ts';
import { Button } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';
import { Textarea } from '../ui/input.tsx';

// R8 S1: the reply box under a thread, for staff only. On while the customer's last message is under 24 hours old and the
// number is connected; otherwise the reason is shown and nothing can be typed. The api enforces the same rules.
const NEAR_LIMIT = 3500;

/** True on a phone or tablet (the main pointer is a finger). */
export function isTouchScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
}

export type ComposerBlock = 'window' | 'number' | null;

/** Pure: why the box is off (or null). `now` is a parameter so the boundary is testable. */
export function composerBlock(
  chat: { lastInboundAt: string | null; numberHealth: string },
  now: number,
): ComposerBlock {
  if (chat.numberHealth === 'broken' || chat.numberHealth === 'not_connected') return 'number';
  if (!chat.lastInboundAt || now - new Date(chat.lastInboundAt).getTime() >= WA_WINDOW_MS) {
    return 'window';
  }
  return null;
}

export function MessageComposer({
  projectId,
  conversationId,
  name,
  block,
  onSent,
}: {
  projectId: string;
  conversationId: string;
  name: string;
  block: ComposerBlock;
  onSent: () => void;
}) {
  const t = useTranslations('inbox.thread.composer');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One id per message being written: a double click sends the same id, which the api treats as one message.
  const requestId = useRef<string>(crypto.randomUUID());

  if (block) {
    return (
      <div className="flex flex-none items-center gap-2 border-role-line border-t bg-role-page px-4 py-2.5 text-label text-role-ink-muted">
        <Icon name="lock" size="sm" />
        <span>{block === 'window' ? t('windowClosed') : t('numberNotConnected')}</span>
      </div>
    );
  }

  async function submit(e?: FormEvent): Promise<void> {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    const res = await sendWhatsAppMessage({
      projectId,
      conversationId,
      text: body,
      clientRequestId: requestId.current,
    });
    setBusy(false);
    if (res.ok) {
      setText('');
      requestId.current = crypto.randomUUID();
      onSent();
      return;
    }
    const reason = res.error.details?.reason;
    setError(
      reason === 'window_closed' || reason === 'number_not_connected'
        ? t(`error.${reason}`)
        : t('error.generic'),
    );
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    // Enter sends, Shift+Enter adds a line (not while an input method is composing). On a touch screen Enter is a new line
    // and the Send button sends: that is what people expect from a phone keyboard.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouchScreen()) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-none items-end gap-2 border-role-line border-t bg-role-page px-4 py-3"
    >
      <div className="min-w-0 flex-1">
        <Textarea
          aria-label={t('label', { name })}
          placeholder={t('placeholder')}
          value={text}
          maxLength={WA_MAX_TEXT}
          rows={1}
          className="max-h-40 min-h-10"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={busy}
        />
        {text.length >= NEAR_LIMIT ? (
          <small className="mt-1 block text-[12px] text-role-ink-muted">
            {t('counter', { n: text.length, max: WA_MAX_TEXT })}
          </small>
        ) : null}
        {error ? (
          <p className="mt-1 text-label text-role-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="primary" loading={busy} disabled={!text.trim()}>
        {busy ? t('sending') : t('send')}
      </Button>
    </form>
  );
}
