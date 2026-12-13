'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useRef, useState } from 'react';
import type { HubPlatform } from '../../contracts/hub.ts';
import { disconnectIntegration } from '../../lib/actions/hub.ts';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useIntegrationError } from './use-integration-error.ts';

// L6: the confirm step of Disconnect. Plain words: what goes, what stays, that the client can connect again. Cancel has
// the focus. While the request runs nothing can close the dialog, so the screen never claims a state the api has not
// reached; a double click sends one request.
export function DisconnectDialog({
  projectId,
  platform,
  returnFocusTo,
  onClose,
  onDisconnected,
  numberId,
  label,
  last4,
}: {
  projectId: string;
  platform: HubPlatform;
  returnFocusTo: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** The api answered ok: the card must now say Not connected and forget its unfinished marker. */
  onDisconnected: () => void;
  /** Set for one WhatsApp number. Absent for a whole-card disconnect. */
  numberId?: string;
  label?: string | null;
  last4?: string;
}) {
  const t = useTranslations('integrations');
  const toastError = useIntegrationError();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  // A ref, not only state: two clicks in one tick must still send one request.
  const sending = useRef(false);

  const confirm = () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    void disconnectIntegration({
      projectId,
      platform,
      ...(numberId ? { numberId } : {}),
    }).then((res) => {
      sending.current = false;
      setBusy(false);
      if (!res.ok) {
        toastError(res.error);
        return;
      }
      toast(t('disconnect.done', { platform: t(`platform.${platform}`) }));
      onDisconnected();
    });
  };

  const copy = (part: 'removes' | 'stays' | 'after') => {
    const key = `disconnect.byPlatform.${platform}.${part}`;
    return t.has(key) ? t(key) : t(`disconnect.${part}`);
  };
  const title =
    last4 !== undefined
      ? t('disconnect.numberTitle', { label: label?.trim() || last4, last4 })
      : t('disconnect.title', { platform: t(`platform.${platform}`) });

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onEscapeKeyDown={(e) => {
        if (busy) e.preventDefault();
      }}
      title={title}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <Button autoFocus disabled={busy} onClick={onClose}>
            {t('disconnect.cancel')}
          </Button>
          <Button loading={busy} onClick={confirm}>
            {busy ? t('disconnect.working') : t('disconnect.confirm')}
          </Button>
        </>
      }
    >
      <dl className="m-0 flex flex-col gap-3 text-body">
        <div>
          <dt className="font-label text-role-ink">{t('disconnect.removesTitle')}</dt>
          <dd className="m-0 text-role-ink-muted">{copy('removes')}</dd>
        </div>
        <div>
          <dt className="font-label text-role-ink">{t('disconnect.staysTitle')}</dt>
          <dd className="m-0 text-role-ink-muted">{copy('stays')}</dd>
        </div>
      </dl>
      <p className="text-role-ink-muted">{copy('after')}</p>
    </Modal>
  );
}
