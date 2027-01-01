'use client';

import { useTranslations } from 'next-intl';
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { WA_MAX_CAPTION, WA_MAX_TEXT, WA_WINDOW_MS } from '../../contracts/whatsapp.ts';
import { sendWhatsAppMessage } from '../../lib/actions/inbox.ts';
import { checkFile, FILE_ACCEPT, uploadWhatsAppFile } from '../../lib/whatsapp-upload.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';
import { useFileSize } from './message-file.tsx';

// R8 S1, R15: the reply box under a thread. One file (photo, video or document) can be attached; the text box then becomes its caption. Staff and the client's own users. On while the customer's last message is under 24 hours old and the
// number is connected; otherwise the reason is shown and nothing can be typed. The api enforces the same rules.
const NEAR_LIMIT = 3500;

/** True on a phone or tablet (the main pointer is a finger). */
export function isTouchScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
}

/** What one chat's reply box holds. */
type Draft = {
  text: string;
  file: File | null;
  busy: boolean;
  error: string | null;
  earlierSent: boolean;
};
const EMPTY: Draft = { text: '', file: null, busy: false, error: null, earlierSent: false };

/** The id of the message being written in one chat, and every text or caption tried with it, as sent. */
type Attempt = { id: string; tried: Set<string> };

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
  // The pane keeps one composer while the person moves between chats, so everything is held per chat: a text, a file or
  // a notice never shows (or sends) under another customer, and a late answer lands on the chat it was sent from.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const { text, file, busy, error, earlierSent } = drafts[conversationId] ?? EMPTY;
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileSize = useFileSize();
  // One id per message being written: a double click sends the same id, which the api treats as one message.
  // The id stays after a failed send, also when the text changes: the api may have the first try (R20 S2).
  const attempts = useRef(new Map<string, Attempt>());

  function patch(chat: string, change: Partial<Draft>): void {
    setDrafts((all) => ({ ...all, [chat]: { ...(all[chat] ?? EMPTY), ...change } }));
  }

  function attemptOf(chat: string): Attempt {
    let attempt = attempts.current.get(chat);
    if (!attempt) {
      attempt = { id: crypto.randomUUID(), tried: new Set() };
      attempts.current.set(chat, attempt);
    }
    return attempt;
  }

  /** The next send from this chat is a new message. */
  function newRequestId(chat: string): void {
    attempts.current.delete(chat);
  }

  /**
   * The api accepted a send. `duplicate` means it kept an earlier message with this id and ignored this one; if the
   * text changed in between, what is in the box never went out, so it stays and the next Send is a new message.
   */
  function accepted(chat: string, duplicate: boolean): void {
    const unsent = duplicate && attemptOf(chat).tried.size > 1;
    newRequestId(chat);
    patch(chat, unsent ? { busy: false, earlierSent: true } : EMPTY);
    onSent();
  }

  /** The box grows with the text, up to its max height (then it scrolls); empty, it is one line again. */
  function grow(el: HTMLTextAreaElement | null): void {
    if (!el) return;
    el.style.height = 'auto';
    if (el.value) el.style.height = `${el.scrollHeight}px`;
  }

  // The one text box is shared by all chats: fit it again when the chat or its text changes (also when a send empties it).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows what the box shows
  useLayoutEffect(() => grow(box.current), [conversationId, text]);

  if (block) {
    return (
      <div className="flex flex-none items-center gap-2 border-role-line border-t px-4 py-3 text-label text-role-ink-muted">
        <Icon name="lock" size="sm" />
        <span>{block === 'window' ? t('windowClosed') : t('numberNotConnected')}</span>
      </div>
    );
  }

  function pick(e: ChangeEvent<HTMLInputElement>): void {
    const chosen = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!chosen) return;
    const problem = checkFile(chosen);
    if (problem) {
      patch(conversationId, { file: null, error: t(`error.${problem}`), earlierSent: false });
      return;
    }
    patch(conversationId, { file: chosen, error: null, earlierSent: false });
    // A new file is a new message: a double click on the old one must not swallow it.
    newRequestId(conversationId);
  }

  async function submitFile(chosen: File): Promise<void> {
    const chat = conversationId;
    patch(chat, { busy: true, error: null, earlierSent: false });
    const attempt = attemptOf(chat);
    attempt.tried.add(text.trim());
    const res = await uploadWhatsAppFile({
      projectId,
      conversationId: chat,
      file: chosen,
      caption: text,
      clientRequestId: attempt.id,
    });
    if (res.ok) {
      accepted(chat, res.duplicate);
      return;
    }
    // The file stays in the box so the person can try again.
    const known = [
      'window_closed',
      'number_not_connected',
      'too_large',
      'type_not_allowed',
      'empty',
    ];
    patch(chat, {
      busy: false,
      error:
        res.reason && known.includes(res.reason) ? t(`error.${res.reason}`) : t('error.generic'),
    });
  }

  async function submit(e?: FormEvent): Promise<void> {
    e?.preventDefault();
    if (busy) return;
    if (file) {
      await submitFile(file);
      return;
    }
    const body = text.trim();
    if (!body) return;
    const chat = conversationId;
    patch(chat, { busy: true, error: null, earlierSent: false });
    const attempt = attemptOf(chat);
    attempt.tried.add(body);
    // A call that breaks (no network) is a failed send like any other: the text stays and the box works again.
    const res = await sendWhatsAppMessage({
      projectId,
      conversationId: chat,
      text: body,
      clientRequestId: attempt.id,
    }).catch(() => ({ ok: false as const, error: { details: undefined } }));
    if (res.ok) {
      accepted(chat, res.data.duplicate);
      return;
    }
    const reason = res.error.details?.reason;
    patch(chat, {
      busy: false,
      error:
        reason === 'window_closed' || reason === 'number_not_connected'
          ? t(`error.${reason}`)
          : t('error.generic'),
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    // Enter sends, Shift+Enter adds a line (not while an input method is composing). On a touch screen Enter is a new line
    // and the Send button sends: that is what people expect from a phone keyboard.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouchScreen()) {
      e.preventDefault();
      void submit();
    }
  }

  const limit = file ? WA_MAX_CAPTION : WA_MAX_TEXT;
  // A long text typed before attaching: the box keeps it, but a caption this long cannot be sent.
  const captionTooLong = file !== null && text.length > WA_MAX_CAPTION;
  return (
    <form
      onSubmit={submit}
      className="flex flex-none items-end gap-2 border-role-line border-t px-4 py-3.5"
    >
      <input
        ref={picker}
        type="file"
        accept={FILE_ACCEPT}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="file-input"
        onChange={pick}
      />
      <div className="min-w-0 flex-1">
        {file ? (
          <div className="mb-2 flex items-center gap-2 rounded-field border border-role-line bg-role-panel px-3 py-1.5 text-label">
            <span className="min-w-0 flex-1 truncate font-heading text-role-ink">
              <UserText>{file.name}</UserText>
            </span>
            <span className="flex-none text-role-ink-muted">{fileSize(file.size)}</span>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                patch(conversationId, { file: null, error: null, earlierSent: false });
                // The file may have reached the api before the answer got lost. The next message needs its own id, or
                // the api would treat it as that same message and drop it.
                newRequestId(conversationId);
              }}
            >
              {t('removeFile')}
            </Button>
          </div>
        ) : null}
        {/* The paperclip, a one-line box that grows with the text, and Send, all 44px high on one line. */}
        <div className="flex items-end gap-2">
          <button
            type="button"
            aria-label={t('attach')}
            title={t('attach')}
            disabled={busy}
            onClick={() => picker.current?.click()}
            className="focus-ring grid size-11 flex-none cursor-pointer place-items-center rounded-field text-role-ink-muted transition-colors duration-150 hover:bg-role-hover hover:text-role-ink disabled:cursor-default disabled:opacity-45"
          >
            <svg
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-5.5 flex-none"
            >
              <path d="m21 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9" />
            </svg>
          </button>
          <textarea
            ref={box}
            aria-label={file ? t('captionLabel') : t('label', { name })}
            placeholder={file ? t('captionPlaceholder') : t('placeholder')}
            value={text}
            maxLength={limit}
            rows={1}
            className="focus-ring block max-h-40 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-field border border-role-line-strong bg-role-panel px-3.5 py-[9px] text-body text-role-ink leading-6 transition-[border-color] duration-150 placeholder:text-role-ink-muted hover:border-role-ink-faint focus-visible:border-role-ink disabled:cursor-not-allowed disabled:opacity-60"
            onChange={(e) => {
              patch(conversationId, { text: e.target.value, earlierSent: false });
            }}
            onKeyDown={onKeyDown}
            disabled={busy}
          />
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={captionTooLong || (!file && !text.trim())}
            className="min-h-11 flex-none"
          >
            {busy ? t('sending') : t('send')}
          </Button>
        </div>
        {text.length >= (file ? WA_MAX_CAPTION - 100 : NEAR_LIMIT) ? (
          <small
            className={`mt-1 block text-[12px] ${captionTooLong ? 'text-role-danger' : 'text-role-ink-muted'}`}
            role={captionTooLong ? 'alert' : undefined}
          >
            {captionTooLong
              ? t('captionTooLong', { n: text.length, max: limit })
              : t('counter', { n: text.length, max: limit })}
          </small>
        ) : null}
        {/* Always in the page, so a screen reader hears the notice when it is filled. */}
        <p role="status" className={earlierSent ? 'mt-1 text-label text-role-ink' : 'sr-only'}>
          {earlierSent ? t('earlierSent') : null}
        </p>
        {error ? (
          <p className="mt-1 text-label text-role-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
