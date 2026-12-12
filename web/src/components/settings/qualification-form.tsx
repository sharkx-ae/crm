'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import type { QualificationSettings } from '../../contracts/qualification.ts';
import { saveQualification } from '../../lib/actions/qualification.ts';
import {
  QUALIFICATION_DEFINITION_MAX_LENGTH,
  QUALIFICATION_REASON_MAX_LENGTH,
  QUALIFICATION_REASONS_MAX,
} from '../../lib/constants.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Settings → Lead qualification (F10b, mockup "Lead qualification"). One Save sends both definitions and the list. */
export function QualificationForm({
  projectId,
  initial,
}: {
  projectId: string;
  initial: QualificationSettings;
}) {
  const t = useTranslations('qualification');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [mql, setMql] = useState(initial.mqlDefinition);
  const [sql, setSql] = useState(initial.sqlDefinition);
  const [reasons, setReasons] = useState(initial.reasons);
  const [draft, setDraft] = useState('');
  const [pending, start] = useTransition();
  const draftBox = useRef<HTMLDivElement>(null);
  // The clicked button disappears (Remove) or becomes disabled (Add): keep the keyboard user in the form.
  const focusDraft = () => draftBox.current?.querySelector('input')?.focus();

  const add = () => {
    const next = draft.trim();
    if (!next) return;
    if (reasons.some((r) => r.toLowerCase() === next.toLowerCase())) {
      toast(t('taken'), { tone: 'error' });
      return;
    }
    if (reasons.length >= QUALIFICATION_REASONS_MAX) {
      toast(t('cap', { max: QUALIFICATION_REASONS_MAX }), { tone: 'error' });
      return;
    }
    setReasons([...reasons, next]);
    setDraft('');
    focusDraft();
  };

  const remove = (name: string) => {
    if (reasons.length <= 1) {
      toast(t('lastReason'), { tone: 'error' });
      return;
    }
    setReasons(reasons.filter((r) => r !== name));
    focusDraft();
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveQualification({
        projectId,
        mqlDefinition: mql,
        sqlDefinition: sql,
        reasons,
      });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setMql(res.data.mqlDefinition);
      setSql(res.data.sqlDefinition);
      setReasons(res.data.reasons);
      toast(t('saved'));
      router.refresh();
    });
  };

  const hint = t('definitionHint', { max: QUALIFICATION_DEFINITION_MAX_LENGTH });
  return (
    <Card>
      <form onSubmit={save} className="flex flex-col gap-5" noValidate>
        <div>
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="text-label text-role-ink-muted">{t('help')}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('mql')} hint={hint}>
            <Textarea
              rows={4}
              value={mql}
              maxLength={QUALIFICATION_DEFINITION_MAX_LENGTH}
              onChange={(e) => setMql(e.target.value)}
            />
          </Field>
          <Field label={t('sql')} hint={hint}>
            <Textarea
              rows={4}
              value={sql}
              maxLength={QUALIFICATION_DEFINITION_MAX_LENGTH}
              onChange={(e) => setSql(e.target.value)}
            />
          </Field>
        </div>
        <section className="flex max-w-md flex-col gap-3">
          <div>
            <h3 className="font-heading text-body text-role-ink">{t('reasonsTitle')}</h3>
            <p className="text-label text-role-ink-muted">{t('reasonsHelp')}</p>
          </div>
          <ul aria-label={t('reasonsList')} className="m-0 flex list-none flex-col p-0">
            {reasons.map((reason) => (
              <li
                key={reason}
                className="flex items-center justify-between gap-2 border-b border-role-line py-1.5 last:border-b-0"
              >
                <UserText>{reason}</UserText>
                <IconButton
                  icon="x"
                  label={t('remove', { name: reason })}
                  onClick={() => remove(reason)}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <div ref={draftBox} className="min-w-0 flex-1">
              <Field label={t('reasonName')}>
                <Input
                  value={draft}
                  maxLength={QUALIFICATION_REASON_MAX_LENGTH}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      add();
                    }
                  }}
                />
              </Field>
            </div>
            <Button onClick={add} disabled={!draft.trim()}>
              {t('add')}
            </Button>
          </div>
        </section>
        <div>
          <Button variant="primary" type="submit" loading={pending}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
