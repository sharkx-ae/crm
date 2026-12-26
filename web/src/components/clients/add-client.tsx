'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  type BusinessType,
  type CreateProjectRequest,
  website as websiteShape,
} from '../../contracts/projects.ts';
import { createProject } from '../../lib/actions/projects.ts';
import { BUSINESS_TYPES, PROJECT_CITIES } from '../../lib/constants.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const FORM_ID = 'add-client-form';

// New client project (super admin). The first client user's email is optional: empty creates the project only,
// and a non-empty value must contain "@". The invite name is derived from the email by the api. On success the
// project opens on its Overview.
export function AddClient({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const t = useTranslations('projects.create');
  const tCity = useTranslations('projects.city');
  const tType = useTranslations('projects.businessType.option');
  const tUi = useTranslations('ui');
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const [pending, start] = useTransition();
  const showError = useErrorToast();
  const [form, setForm] = useState<{
    name: string;
    city: CreateProjectRequest['city'];
    industry: string;
    businessType: BusinessType;
    email: string;
    website: string;
  }>({ name: '', city: 'Dubai', industry: '', businessType: 'b2c', email: '', website: '' });
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const site = form.website.trim();
  const siteInvalid = site !== '' && !websiteShape.safeParse(site).success;
  const email = form.email.trim();
  // Whitespace-only counts as none. A non-empty value must contain "@" or the button stays disabled.
  const emailInvalid = email !== '' && !email.includes('@');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (siteInvalid || emailInvalid) return; // a bad website or email creates nothing
    start(async () => {
      const res = await createProject({
        name: form.name,
        city: form.city,
        industry: form.industry,
        businessType: form.businessType,
        ...(email ? { firstUser: { email } } : {}),
        ...(site ? { website: site } : {}),
      });
      if (!res.ok) {
        showError(res.error);
        return;
      }
      setOpen(false);
      toast(
        email
          ? t(res.data.firstUserStatus === 'active' ? 'createdAdded' : 'created', {
              name: form.name.trim(),
              email,
            })
          : t('createdOnly', { name: form.name.trim() }),
      );
      router.push(`/p/${res.data.projectId}/overview`);
    });
  };

  const ready = Boolean(form.name.trim() && form.industry.trim() && form.city) && !emailInvalid;

  return (
    <>
      <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>
        {t('button')}
      </Button>
      <Modal
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
        }}
        title={t('title')}
        description={t('description')}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{tUi('cancel')}</Button>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              loading={pending}
              disabled={!ready}
            >
              {pending ? t('submitting') : t('submit')}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label={t('name')}>
            <Input
              value={form.name}
              onChange={(e) => set('name')(e.target.value)}
              placeholder={t('namePlaceholder')}
              required
            />
          </Field>
          <div className="grid gap-4 rail:grid-cols-2">
            <Field label={t('city')}>
              <Select
                value={form.city}
                onValueChange={set('city')}
                options={PROJECT_CITIES.map((c) => ({ value: c, label: tCity(c) }))}
              />
            </Field>
            <Field label={t('industry')}>
              <Input
                value={form.industry}
                onChange={(e) => set('industry')(e.target.value)}
                placeholder={t('industryPlaceholder')}
                required
              />
            </Field>
          </div>
          <Field label={t('businessType')} hint={t('businessTypeHint')}>
            <Select
              value={form.businessType}
              onValueChange={set('businessType')}
              options={BUSINESS_TYPES.map((v) => ({ value: v, label: tType(v) }))}
            />
          </Field>
          <Field
            label={t('email')}
            hint={t('emailHint')}
            {...(emailInvalid ? { error: t('emailInvalid') } : {})}
          >
            <Input
              type="email"
              inputMode="email"
              autoComplete="off"
              value={form.email}
              onChange={(e) => set('email')(e.target.value)}
              placeholder={t('emailPlaceholder')}
              dir="ltr"
            />
          </Field>
          <Field
            label={t('website')}
            hint={t('websiteHint')}
            {...(touched && siteInvalid ? { error: t('websiteInvalid') } : {})}
          >
            <Input
              type="url"
              inputMode="url"
              autoComplete="off"
              value={form.website}
              onChange={(e) => set('website')(e.target.value)}
              placeholder={t('websitePlaceholder')}
              dir="ltr"
            />
          </Field>
        </form>
      </Modal>
    </>
  );
}
