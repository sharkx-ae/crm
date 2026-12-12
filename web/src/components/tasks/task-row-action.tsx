'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import type { Task } from '../../contracts/tasks.ts';
import { completeTask } from '../../lib/actions/tasks.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** The green box a finished task shows where its buttons were. */
export function DoneBadge() {
  const t = useTranslations('tasks.list');
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 rounded-btn border border-yan-blue/30 bg-yan-blue/10 px-3 py-1.5 font-label text-role-ink"
    >
      <Icon name="check" size="sm" />
      {t('markedDone')}
    </span>
  );
}

/** "Mark done" for one task. One call, one audit row; the list refreshes behind it. */
export function MarkDone({
  projectId,
  taskId,
  title,
  onBusy,
  onDone,
}: {
  projectId: string;
  taskId: string;
  title: string;
  onBusy?: (busy: boolean) => void;
  /** The finished task, as the server answered: the screen shows it at once. */
  onDone?: (done: Task) => void;
}) {
  const t = useTranslations('tasks.list');
  const tToast = useTranslations('tasks.toast');
  const fail = useErrorToast();
  const { toast } = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const running = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    onBusy?.(true);
    try {
      const res = await completeTask({ projectId, id: taskId });
      if (!res.ok) {
        fail(res.error);
        return;
      }
      onDone?.(res.data);
      setDone(true);
      toast(tToast('done'));
      router.refresh();
    } finally {
      running.current = false;
      setBusy(false);
      onBusy?.(false);
    }
  };

  if (done) return <DoneBadge />;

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
