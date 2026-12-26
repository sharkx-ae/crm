'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { StaffLeadRow } from '../../contracts/leads.ts';
import { updateLead } from '../../lib/actions/leads.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { wallClock } from '../../lib/wall-clock.ts';
import { useProject } from '../shell/project-context.tsx';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { useLeadPatch } from './lead-overlay.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

const FIELDS = [
  'name',
  'phone',
  'email',
  'campaign',
  'services',
  'product',
  'appointment',
] as const;
type Values = Record<(typeof FIELDS)[number], string>;
type Errors = Partial<Values>;
const DUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const KNOWN = new Set(['phone_invalid', 'email_invalid', 'phone_taken', 'contact_needs_key']);

const initial = (lead: StaffLeadRow, timezone: string): Values => ({
  name: lead.name ?? '',
  phone: lead.phone ?? '',
  email: lead.email ?? '',
  campaign: lead.campaign ?? '',
  services: lead.services ?? '',
  product: lead.product ?? '',
  appointment: lead.appointmentAt ? wallClock(lead.appointmentAt, timezone) : '',
});

/**
 * Edit a lead's name, phone, email and campaign (L7), services, product and appointment (R18). Staff only. Only the fields that changed are sent; an emptied
 * field clears it. Name, phone and email belong to the contact, so a hint says they reach its other leads too. The
 * server's answer is shown at once (overlay) and the page refreshes behind it. `onDirtyChange` lets the drawer ask
 * before it throws typed text away.
 */
export function LeadEditForm({
  lead,
  projectId,
  onDone,
  onCancel,
  onDirtyChange,
}: {
  lead: StaffLeadRow;
  projectId: string;
  onDone: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useTranslations('leads.edit');
  const tToast = useTranslations('leads.toast');
  const router = useRouter();
  const { toast } = useToast();
  const fail = useErrorToast();
  const overlay = useLeadPatch();
  const { timezone } = useProject();
  const start = initial(lead, timezone);
  const appointment = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<Values>(start);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  usePauseRefresh(true);

  const changed = FIELDS.filter((f) => values[f].trim() !== start[f]);
  const dirty = changed.length > 0;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  const set = (field: keyof Values) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || busy) return;
    // A date without a time reads as empty; without this check it would look like "no appointment".
    if (
      appointment.current?.validity.badInput ||
      (values.appointment && !DUE.test(values.appointment))
    ) {
      setErrors({ appointment: t('errors.appointment_invalid') });
      return;
    }
    setBusy(true);
    try {
      const body = Object.fromEntries(changed.map((f) => [f, values[f].trim() || null]));
      const res = await updateLead({ projectId, leadId: lead.id, ...body });
      if (!res.ok) {
        const issues = res.error.details?.issues;
        const next: Errors = {};
        if (Array.isArray(issues)) {
          for (const issue of issues as { path?: string; code?: string }[]) {
            const path = issue.path as keyof Values;
            if (FIELDS.includes(path) && issue.code && KNOWN.has(issue.code)) {
              next[path] = t(`errors.${issue.code as 'phone_invalid'}`);
            }
          }
        }
        if (Object.keys(next).length > 0) setErrors(next);
        else fail(res.error);
        return;
      }
      const saved = res.data.lead;
      overlay.patch(lead.id, undefined, {
        name: saved.name,
        phone: saved.phone,
        phoneDisplay: saved.phoneDisplay,
        email: saved.email,
        campaign: saved.campaign,
        services: saved.services,
        product: saved.product,
        appointmentAt: saved.appointmentAt,
      });
      toast(tToast(res.data.changed ? 'edited' : 'editedNone'));
      router.refresh();
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3.5" noValidate>
      <p className="text-label text-role-ink-muted">{t('sharedHint')}</p>
      <Field label={t('name')} error={errors.name}>
        <Input value={values.name} onChange={set('name')} maxLength={120} autoComplete="off" />
      </Field>
      <Field label={t('phone')} error={errors.phone}>
        <Input
          value={values.phone}
          onChange={set('phone')}
          dir="ltr"
          inputMode="tel"
          maxLength={40}
          autoComplete="off"
        />
      </Field>
      <Field label={t('email')} error={errors.email}>
        <Input
          value={values.email}
          onChange={set('email')}
          dir="ltr"
          inputMode="email"
          maxLength={254}
          autoComplete="off"
        />
      </Field>
      <Field label={t('campaign')} error={errors.campaign}>
        <Input
          value={values.campaign}
          onChange={set('campaign')}
          maxLength={200}
          autoComplete="off"
        />
      </Field>
      <Field label={t('services')}>
        <Input
          value={values.services}
          onChange={set('services')}
          maxLength={500}
          autoComplete="off"
        />
      </Field>
      <Field label={t('product')}>
        <Input
          value={values.product}
          onChange={set('product')}
          maxLength={200}
          autoComplete="off"
        />
      </Field>
      <Field
        label={t('appointment')}
        hint={t('appointmentHint', { zone: timezone })}
        error={errors.appointment}
      >
        <Input
          ref={appointment}
          type="datetime-local"
          value={values.appointment}
          onChange={set('appointment')}
          max="9999-12-31T23:59"
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
          {busy ? t('saving') : t('save')}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
