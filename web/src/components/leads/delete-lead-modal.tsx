'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { deleteLead } from '../../lib/actions/leads.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { usePauseRefresh } from './refresh-pause.tsx';

export type DeleteTarget = { id: string; label: string };

/**
 * Asks before a lead is deleted for good (L7): says what goes and what stays, and offers no undo. Focus starts on the
 * dialog's first control (never on Delete). A lead already gone (404) counts as done.
 */
export function DeleteLeadModal({
  target,
  projectId,
  onClose,
  onDeleted,
}: {
  target: DeleteTarget | null;
  projectId: string;
  onClose: () => void;
  /** The lead is gone: remove it from the screen. */
  onDeleted: (id: string) => void;
}) {
  const t = useTranslations('leads.delete');
  const tToast = useTranslations('leads.toast');
  const { toast } = useToast();
  const fail = useErrorToast();
  const [busy, setBusy] = useState(false);
  usePauseRefresh(target !== null);

  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const res = await deleteLead({ projectId, leadId: target.id });
      if (!res.ok && res.error.code !== 'NOT_FOUND') {
        fail(res.error);
        return;
      }
      toast(tToast('deleted'));
      onDeleted(target.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('title')}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void confirm()}>
            {busy ? t('deleting') : t('confirm')}
          </Button>
        </>
      }
    >
      <p>
        <UserText>{t('body', { name: target?.label ?? '' })}</UserText>
      </p>
      <p className="text-role-ink-muted">{t('stays')}</p>
    </Modal>
  );
}
