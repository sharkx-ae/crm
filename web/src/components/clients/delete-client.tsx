'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { deleteProject } from '../../lib/actions/projects.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * The trash button of a Clients row and its one confirmation (R5 S2, super admin only). Same behaviour as Disconnect:
 * Cancel has the focus; while the request runs nothing closes the dialog; a double click sends one request. It is a
 * secondary button, so "Add client" stays the page's one Spectrum primary.
 */
export function DeleteClient({ projectId, name }: { projectId: string; name: string }) {
  const t = useTranslations('projects.delete');
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  // The Delete button itself: focus goes back to it on cancel even where a click does not focus a button (Safari).
  const trigger = useRef<HTMLElement | null>(null);

  const confirm = () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    void deleteProject({ projectId }).then((res) => {
      sending.current = false;
      setBusy(false);
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setOpen(false);
      toast(t('done', { name }));
      // The row (and its button) is gone: focus goes to the client search. If this client was the open one, leave it.
      if (pathname.includes(`/p/${projectId}`)) router.push('/clients');
      else router.refresh();
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('input[type="search"]')?.focus(),
      );
    });
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        icon="trash"
        aria-label={t('button', { name })}
        title={t('button', { name })}
        onClick={(e) => {
          trigger.current = e.currentTarget;
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) setOpen(false);
        }}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        title={t('title', { name })}
        returnFocusTo={trigger}
        footer={
          <>
            <Button autoFocus disabled={busy} onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button loading={busy} onClick={confirm}>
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
        <p className="text-role-ink-muted">{t('after')}</p>
      </Modal>
    </>
  );
}
