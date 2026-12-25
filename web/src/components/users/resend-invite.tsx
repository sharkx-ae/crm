'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { UserSummary } from '../../contracts/auth.ts';
import { resendInvite } from '../../lib/actions/users.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Sends an invited person a fresh 72-hour link; the earlier one stops working. */
export function ResendInvite({ user }: { user: UserSummary }) {
  const t = useTranslations('team.invite');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const res = await resendInvite({ userId: user.id });
      if (res.ok) toast(t('sent', { email: user.email }));
      else if (res.error.code === 'CONFLICT') toast(t('notInvited'), { tone: 'error' });
      else showError(res.error);
      // Also after a refusal: they may have accepted, or been disabled or deleted, since this list was loaded.
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="sm"
      icon="refresh"
      loading={busy}
      aria-label={t('resendTo', { name: user.name })}
      onClick={() => void send()}
    >
      {t('resend')}
    </Button>
  );
}
