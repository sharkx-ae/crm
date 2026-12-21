'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useRef, useState, useTransition } from 'react';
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
import { Chip } from '../ui/chip.tsx';
import { Field } from '../ui/field.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { SaveBar, SettingsHeader } from './settings-shell.tsx';

const FORM_ID = 'qualification-form';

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
  const [saved, setSaved] = useState(initial);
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
      setSaved(res.data);
      setMql(res.data.mqlDefinition);
      setSql(res.data.sqlDefinition);
      setReasons(res.data.reasons);
      toast(t('saved'));
      router.refresh();
    });
  };

  const dirty =
    mql !== saved.mqlDefinition ||
    sql !== saved.sqlDefinition ||
    reasons.length !== saved.reasons.length ||
    reasons.some((r, i) => r !== saved.reasons[i]);
  const discard = () => {
    setMql(saved.mqlDefinition);
    setSql(saved.sqlDefinition);
    setReasons(saved.reasons);
    setDraft('');
  };

  const hint = t('definitionHint', { max: QUALIFICATION_DEFINITION_MAX_LENGTH });
  const outcome = (key: 'mql' | 'sql' | 'nq', body: ReactNode) => (
    <section
      key={key}
      className="flex min-w-0 flex-col gap-3 rounded-card border border-role-line bg-role-panel p-4 rail:p-5"
    >
      <div>
        <h3 className="m-0 flex items-center gap-2 font-heading text-body text-role-ink">
          <Chip tone={key}>{t(`outcomes.${key}.name`)}</Chip>
        </h3>
        <p className="mt-2 text-label text-role-ink-muted">{t(`outcomes.${key}.description`)}</p>
        <p className="yan-label mt-2 text-role-ink-muted">{t(`outcomes.${key}.rule`)}</p>
      </div>
      {body}
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      <SettingsHeader title={t('title')} help={t('help')} />
      <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 lg:grid-cols-3">
          {outcome(
            'mql',
            <Field label={t('mql')} hint={hint}>
              <Textarea
                rows={4}
                value={mql}
                maxLength={QUALIFICATION_DEFINITION_MAX_LENGTH}
                onChange={(e) => setMql(e.target.value)}
              />
            </Field>,
          )}
          {outcome(
            'sql',
            <Field label={t('sql')} hint={hint}>
              <Textarea
                rows={4}
                value={sql}
                maxLength={QUALIFICATION_DEFINITION_MAX_LENGTH}
                onChange={(e) => setSql(e.target.value)}
              />
            </Field>,
          )}
          {outcome(
            'nq',
            <div className="flex flex-col gap-3">
              <div>
                <h4 className="font-heading text-body text-role-ink">{t('reasonsTitle')}</h4>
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
                <div ref={draftBox} className="min-w-0 flex-1 basis-40">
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
            </div>,
          )}
        </div>
      </form>
      <SaveBar dirty={dirty} pending={pending} formId={FORM_ID} onDiscard={discard} />
    </div>
  );
}
