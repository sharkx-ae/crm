'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { StaffLeadRow } from '../../contracts/leads.ts';
import { updateLead } from '../../lib/actions/leads.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { useProject } from '../shell/project-context.tsx';
import { IconButton } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { useLeadPatch } from './lead-overlay.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

/**
 * A lead's name in the table with a pencil beside it (R18 S4, staff only). The pencil swaps the name for a text box in
 * the same place: Enter or the tick saves, Esc or the cross leaves it as it was. Every other field stays in the full
 * edit form. An empty name is not saved here; the form can clear one.
 */
export function QuickName({
  lead,
  label,
  children,
}: {
  lead: StaffLeadRow;
  /** What the row calls this lead, for the pencil's accessible name. */
  label: string;
  children: ReactNode;
}) {
  const t = useTranslations('leads.quickName');
  const tToast = useTranslations('leads.toast');
  const project = useProject();
  const router = useRouter();
  const { toast } = useToast();
  const fail = useErrorToast();
  const overlay = useLeadPatch();
  // The text being typed; null while the name is only shown.
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = value !== null;
  const input = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLSpanElement>(null);
  const wasEditing = useRef(false);
  usePauseRefresh(editing);

  // Focus goes into the box with the name selected, and back to the pencil afterwards.
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (wasEditing.current) pencil.current?.querySelector('button')?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (value === null) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        {children}
        <span ref={pencil} className="flex-none">
          <IconButton
            icon="edit"
            label={t('edit', { name: label })}
            title={t('edit', { name: label })}
            onClick={() => setValue(lead.name ?? '')}
            className="opacity-60 hover:opacity-100 focus-visible:opacity-100"
          />
        </span>
      </div>
    );
  }

  const name = value.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name || busy) return;
    if (name === lead.name) {
      setValue(null);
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
      setValue(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    // The row opens the lead on a click: nothing inside the editor should.
    // biome-ignore lint/a11y/noStaticElementInteractions: only keeps clicks from reaching the row
    // biome-ignore lint/a11y/useKeyWithClickEvents: only keeps clicks from reaching the row
    <div onClick={(e) => e.stopPropagation()}>
      <form
        onSubmit={(e) => void save(e)}
        className="flex min-w-[240px] max-w-[360px] items-center gap-1"
      >
        <Input
          ref={input}
          size="sm"
          aria-label={t('label')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) setValue(null);
          }}
          readOnly={busy}
          maxLength={120}
          autoComplete="off"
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
          onClick={() => setValue(null)}
          className="flex-none"
        />
      </form>
    </div>
  );
}
