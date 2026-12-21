'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useState } from 'react';
import type { StaffLeadRow } from '../../contracts/leads.ts';
import { updateLead } from '../../lib/actions/leads.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input } from '../ui/input.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { useLeadPatch } from './lead-overlay.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

type Values = { name: string; phone: string; email: string; campaign: string };
type Errors = Partial<Record<keyof Values, string>>;
const FIELDS = ['name', 'phone', 'email', 'campaign'] as const;
const KNOWN = new Set(['phone_invalid', 'email_invalid', 'phone_taken', 'contact_needs_key']);

const initial = (lead: StaffLeadRow): Values => ({
  name: lead.name ?? '',
  phone: lead.phone ?? '',
  email: lead.email ?? '',
  campaign: lead.campaign ?? '',
});

/**
 * Edit a lead's name, phone, email and campaign (L7, staff only). Only the fields that changed are sent; an emptied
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
  const start = initial(lead);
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
