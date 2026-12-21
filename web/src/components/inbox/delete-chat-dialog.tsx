'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useRef, useState } from 'react';
import { deleteChat } from '../../lib/actions/inbox.ts';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * Delete one chat (staff only). Same behaviour as the other delete dialogs: Cancel has the focus, nothing closes while the
 * request runs, a double click sends one request. The person and their leads stay; only the chat goes.
 */
export function DeleteChatDialog({
  projectId,
  conversationId,
  name,
  returnFocusTo,
  onClose,
  onDeleted,
}: {
  projectId: string;
  conversationId: string;
  name: string;
  returnFocusTo?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('inbox.deleteChat');
  const { toast } = useToast();
  const showError = useErrorToast();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const confirm = () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    void deleteChat({ projectId, conversationId }).then((res) => {
      sending.current = false;
      setBusy(false);
      if (!res.ok && res.error.code !== 'NOT_FOUND') {
        showError(res.error);
        return;
      }
      toast(t('done'));
      onDeleted();
    });
  };

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onEscapeKeyDown={(e) => {
        if (busy) e.preventDefault();
      }}
      title={t('title', { name })}
      {...(returnFocusTo ? { returnFocusTo } : {})}
      footer={
        <>
          <Button autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={confirm}>
            {busy ? t('working') : t('confirm')}
          </Button>
        </>
      }
    >
      <dl className="m-0 flex flex-col gap-3 text-body">
        <div>
          <dt className="font-label text-role-ink">{t('removesTitle')}</dt>
          <dd className="m-0 text-role-ink-muted">{t('removes')}</dd>
        </div>
        <div>
          <dt className="font-label text-role-ink">{t('staysTitle')}</dt>
          <dd className="m-0 text-role-ink-muted">{t('stays')}</dd>
        </div>
      </dl>
    </Modal>
  );
}
