'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { WaNumberDeleteCounts } from '../../contracts/whatsapp.ts';
import { deleteWaNumber, previewWaNumberDelete } from '../../lib/actions/whatsapp.ts';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useIntegrationError } from './use-integration-error.ts';

// R7 S2: the confirmation of Delete on a WhatsApp number. It counts what will go before anything is asked of the
// person, and offers no undo. Cancel has the focus. While the request runs nothing can close the dialog, and a double
// click sends one request. A number already gone (404) counts as done.
export function DeleteNumberDialog({
  projectId,
  numberId,
  label,
  last4,
  returnFocusTo,
  onClose,
  onDeleted,
}: {
  projectId: string;
  numberId: string;
  label: string | null;
  last4: string;
  returnFocusTo: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('integrations.whatsapp.delete');
  const toastError = useIntegrationError();
  const { toast } = useToast();
  const [counts, setCounts] = useState<WaNumberDeleteCounts | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // A ref, not only state: two clicks in one tick must still send one request.
  const sending = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: counted once per opening
  useEffect(() => {
    let live = true;
    void previewWaNumberDelete({ projectId, numberId }).then((res) => {
      if (!live) return;
      if (res.ok) setCounts(res.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const confirm = () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    void deleteWaNumber({ projectId, numberId }).then((res) => {
      sending.current = false;
      setBusy(false);
      if (!res.ok && res.error.code !== 'NOT_FOUND') {
        toastError(res.error);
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
      title={t('title', { label: label?.trim() || last4, last4 })}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="danger" loading={busy} disabled={!counts} onClick={confirm}>
            {busy ? t('working') : t('confirm')}
          </Button>
        </>
      }
    >
      {counts ? (
        <>
          <p>{t('body', counts)}</p>
          <p className="text-role-ink-muted">{t('note')}</p>
        </>
      ) : (
        <p className="text-role-ink-muted" role="status">
          {failed ? t('countsError') : t('counting')}
        </p>
      )}
    </Modal>
  );
}
