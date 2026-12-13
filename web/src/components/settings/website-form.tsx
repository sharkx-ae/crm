'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { website as websiteShape } from '../../contracts/projects.ts';
import { updateProjectWebsite } from '../../lib/actions/projects.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/**
 * Client settings → Business hours, above the hours (R5). Its own form and its own save: saving the website never
 * sends the hours and saving the hours never sends the website. Save is secondary so the hours form keeps the page's
 * one Spectrum primary. Clear is ghost.
 */
export function WebsiteForm({
  projectId,
  website: saved,
}: {
  projectId: string;
  website: string | null;
}) {
  const t = useTranslations('projects.website');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [value, setValue] = useState(saved ?? '');
  const [pending, start] = useTransition();
  const [touched, setTouched] = useState(false);

  const trimmed = value.trim();
  const invalid = trimmed !== '' && !websiteShape.safeParse(trimmed).success;

  const send = (next: string | null) =>
    start(async () => {
      const res = await updateProjectWebsite({ projectId, website: next });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setValue(res.data.website ?? '');
      setTouched(false);
      toast(next === null ? t('cleared') : res.data.hasFavicon ? t('saved') : t('savedNoIcon'));
      router.refresh();
    });

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid) return;
    send(trimmed === '' ? null : trimmed);
  };

  return (
    <Card>
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div>
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="text-label text-role-ink-muted">{t('help')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-120 min-w-0 flex-1">
            <Field label={t('label')} {...(touched && invalid ? { error: t('invalid') } : {})}>
              <Input
                type="url"
                inputMode="url"
                autoComplete="off"
                dir="ltr"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={t('placeholder')}
              />
            </Field>
          </div>
          <div className="flex flex-none items-center gap-2">
            <Button type="submit" loading={pending}>
              {pending ? t('saving') : t('save')}
            </Button>
            <Button
              variant="ghost"
              disabled={pending || saved === null}
              onClick={() => {
                setValue('');
                send(null);
              }}
            >
              {t('clear')}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
