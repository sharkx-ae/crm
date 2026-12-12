'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { LeadNote } from '../../contracts/leads.ts';
import { addLeadNote, listLeadNotes } from '../../lib/actions/leads.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Staff-only notes section for the lead drawer (F3c T14). Never shown to clients. */
export function LeadNotes({ projectId, leadId }: { projectId: string; leadId: string }) {
  const t = useTranslations('leads.notes');
  const format = useProjectFormat();
  const { toast } = useToast();
  const fail = useErrorToast();
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, start] = useTransition();
  const submitting = useRef(false);

  useEffect(() => {
    start(async () => {
      const res = await listLeadNotes({ projectId, leadId });
      if (!res.ok) return fail(res.error);
      setNotes(res.data.notes);
    });
  }, [projectId, leadId, fail]);

  const submit = () => {
    const text = draft.trim();
    if (!text || submitting.current) return;
    submitting.current = true;
    start(async () => {
      try {
        const res = await addLeadNote({ projectId, leadId, text });
        if (!res.ok) return fail(res.error);
        setNotes((prev) => [res.data.note, ...prev]);
        setDraft('');
        toast(t('added'));
      } finally {
        submitting.current = false;
      }
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="sr-only">{t('label')}</span>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={t('placeholder')}
          className="w-full resize-y rounded-field border border-role-line-strong bg-role-panel px-3 py-2 text-role-ink outline-none placeholder:text-role-ink-muted focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-role-accent"
        />
      </label>
      <div>
        <Button size="sm" loading={pending} disabled={!draft.trim()} onClick={submit}>
          {t('add')}
        </Button>
      </div>
      {notes.length === 0 ? (
        <p className="text-label text-role-ink-muted">{t('empty')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {notes.map((note) => (
            <li key={note.id} className="text-start text-label">
              <p className="text-role-ink-muted">
                {note.authorName ?? t('unknownAuthor')} · {format.ago(note.createdAt)}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-role-ink [overflow-wrap:anywhere]">
                <UserText>{note.text}</UserText>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
