'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { StaffLeadRow } from '../../contracts/leads.ts';
import { updateLead } from '../../lib/actions/leads.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { useProject } from '../shell/project-context.tsx';
import { IconButton } from '../ui/button.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { useLeadPatch } from './lead-overlay.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

/**
 * A lead's name in the drawer's heading, edited in place (R18 S4, staff only). Looks like the heading it replaces, with
 * a thin line under it: Enter or the tick saves, Esc (handled by the drawer) or the cross leaves it as it was. Every
 * other field stays in the full edit form. An empty name is not saved here; the form can clear one.
 */
export function QuickName({ lead, onDone }: { lead: StaffLeadRow; onDone: () => void }) {
  const t = useTranslations('leads.quickName');
  const tToast = useTranslations('leads.toast');
  const project = useProject();
  const router = useRouter();
  const { toast } = useToast();
  const fail = useErrorToast();
  const overlay = useLeadPatch();
  const [value, setValue] = useState(lead.name ?? '');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  usePauseRefresh(true);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const name = value.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name || busy) return;
    if (name === lead.name) {
      onDone();
      return;
    }
    setBusy(true);
    try {
      const res = await updateLead({ projectId: project.id, leadId: lead.id, name });
      if (!res.ok) {
        fail(res.error);
        return;
      }
      overlay.patch(lead.id, undefined, { name: res.data.lead.name });
      toast(tToast('edited'));
      onDone();
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="-my-1.5 flex min-w-0 flex-1 items-center gap-1">
      <input
        ref={input}
        aria-label={t('label')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        readOnly={busy}
        maxLength={120}
        autoComplete="off"
        className="min-w-0 flex-1 border-0 border-role-focus border-b-2 bg-transparent p-0 font-heading text-role-ink text-xl outline-none"
      />
      <IconButton
        type="submit"
        icon="check"
        label={t('save')}
        title={t('save')}
        disabled={!name || busy}
        className="flex-none"
      />
      <IconButton
        icon="x"
        label={t('cancel')}
        title={t('cancel')}
        disabled={busy}
        onClick={onDone}
        className="flex-none"
      />
    </form>
  );
}
