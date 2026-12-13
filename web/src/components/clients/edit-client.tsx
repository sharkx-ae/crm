'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import type { ProjectCity } from '../../contracts/projects.ts';
import { updateProjectDetails } from '../../lib/actions/projects.ts';
import { PROJECT_CITIES } from '../../lib/constants.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const cityOf = (v: string | null): ProjectCity =>
  (PROJECT_CITIES as readonly string[]).includes(v ?? '') ? (v as ProjectCity) : 'Dubai';

/**
 * The pencil button of a Clients row and its dialog: name, city and industry (staff). Secondary buttons only, so
 * "Add client" stays the page's one Spectrum primary. The website, time zone and hours keep their own forms.
 */
export function EditClient({
  projectId,
  name,
  city,
  industry,
}: {
  projectId: string;
  name: string;
  city: string | null;
  industry: string | null;
}) {
  const t = useTranslations('projects.edit');
  const tCreate = useTranslations('projects.create');
  const tCity = useTranslations('projects.city');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const trigger = useRef<HTMLElement | null>(null);
  const [form, setForm] = useState({ name, city: cityOf(city), industry: industry ?? '' });
  const [nameTaken, setNameTaken] = useState(false);

  const ready = form.name.trim() !== '' && form.industry.trim() !== '';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    start(async () => {
      const res = await updateProjectDetails({ projectId, ...form });
      if (!res.ok) {
        if (res.error.code === 'CONFLICT') {
          setNameTaken(true);
          return;
        }
        showError(res.error);
        return;
      }
      setOpen(false);
      toast(t('saved', { name: res.data.name }));
      router.refresh();
    });
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        icon="edit"
        aria-label={t('button', { name })}
        title={t('button', { name })}
        onClick={(e) => {
          trigger.current = e.currentTarget;
          setForm({ name, city: cityOf(city), industry: industry ?? '' });
          setNameTaken(false);
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (!next && !pending) setOpen(false);
        }}
        title={t('title', { name })}
        description={t('description')}
        returnFocusTo={trigger}
        footer={
          <>
            <Button disabled={pending} onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              form={`edit-client-${projectId}`}
              loading={pending}
              disabled={!ready}
            >
              {pending ? t('saving') : t('save')}
            </Button>
          </>
        }
      >
        <form
          id={`edit-client-${projectId}`}
          onSubmit={submit}
          className="flex flex-col gap-4"
          noValidate
        >
          <Field label={tCreate('name')} {...(nameTaken ? { error: t('conflict') } : {})}>
            <Input
              value={form.name}
              onChange={(e) => {
                setNameTaken(false);
                setForm((f) => ({ ...f, name: e.target.value }));
              }}
              required
            />
          </Field>
          <div className="grid gap-4 rail:grid-cols-2">
            <Field label={tCreate('city')}>
              <Select
                value={form.city}
                onValueChange={(v) => setForm((f) => ({ ...f, city: cityOf(v) }))}
                options={PROJECT_CITIES.map((c) => ({ value: c, label: tCity(c) }))}
              />
            </Field>
            <Field label={tCreate('industry')}>
              <Input
                value={form.industry}
                onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))}
                required
              />
            </Field>
          </div>
        </form>
      </Modal>
    </>
  );
}
