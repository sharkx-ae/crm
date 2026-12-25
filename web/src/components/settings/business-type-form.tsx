'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { BusinessType } from '../../contracts/projects.ts';
import { updateProjectBusinessType } from '../../lib/actions/projects.ts';
import { BUSINESS_TYPES } from '../../lib/constants.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Field } from '../ui/field.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Client settings → Client type (R16, staff): B2B or B2C, with what each one does to Contacts. */
export function BusinessTypeForm({
  projectId,
  businessType: saved,
}: {
  projectId: string;
  businessType: BusinessType;
}) {
  const t = useTranslations('projects.businessType');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [value, setValue] = useState<BusinessType>(saved);
  const [pending, start] = useTransition();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await updateProjectBusinessType({ projectId, businessType: value });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      toast(t('saved'));
      router.refresh();
    });
  };

  return (
    <Card>
      <form onSubmit={save} className="flex max-w-120 flex-col gap-4" noValidate>
        <div>
          <h2 className="font-heading text-section text-role-ink">{t('title')}</h2>
          <p className="text-label text-role-ink-muted">{t('help')}</p>
        </div>
        <Field label={t('label')} hint={t(`about.${value}`)}>
          <Select
            value={value}
            onValueChange={(v) => setValue(v as BusinessType)}
            options={BUSINESS_TYPES.map((v) => ({ value: v, label: t(`option.${v}`) }))}
          />
        </Field>
        <p className="text-label text-role-ink-muted">{t('safe')}</p>
        <div>
          <Button variant="primary" type="submit" loading={pending} disabled={value === saved}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
