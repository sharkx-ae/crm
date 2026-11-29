'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { completeTask } from '../../lib/actions/tasks.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** "Mark done" for one task. One call, one audit row; the list refreshes behind it. */
export function MarkDone({
  projectId,
  taskId,
  title,
  onBusy,
}: {
  projectId: string;
  taskId: string;
  title: string;
  onBusy?: (busy: boolean) => void;
}) {
  const t = useTranslations('tasks.list');
  const tToast = useTranslations('tasks.toast');
  const fail = useErrorToast();
  const { toast } = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    onBusy?.(true);
    const res = await completeTask({ projectId, id: taskId });
    setBusy(false);
    onBusy?.(false);
    if (!res.ok) {
      fail(res.error);
      return;
    }
    toast(tToast('done'));
    router.refresh();
  };

  return (
    <Button
      size="sm"
      icon="check"
      loading={busy}
      aria-label={t('markDoneFor', { title })}
      onClick={run}
    >
      {t('markDone')}
    </Button>
  );
}
