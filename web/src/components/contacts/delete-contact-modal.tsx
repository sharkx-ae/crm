'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { deleteContact } from '../../lib/actions/leads.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * Asks before a contact is deleted for good: says what goes with them and offers no undo. A contact already gone (404)
 * counts as done.
 */
export function DeleteContactModal({
  open,
  name,
  contactId,
  projectId,
  onClose,
  onDeleted,
}: {
  open: boolean;
  name: string;
  contactId: string;
  projectId: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('contacts.delete');
  const tToast = useTranslations('contacts.toast');
  const { toast } = useToast();
  const fail = useErrorToast();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await deleteContact({ projectId, contactId });
      if (!res.ok && res.error.code !== 'NOT_FOUND') {
        fail(res.error);
        return;
      }
      toast(tToast('deleted'));
      onDeleted();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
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
        <UserText>{t('body', { name })}</UserText>
      </p>
    </Modal>
  );
}
