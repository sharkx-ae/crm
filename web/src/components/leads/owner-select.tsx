'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { assignLead } from '../../lib/actions/leads.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useLeadPatch } from './lead-overlay.tsx';
import { usePauseRefresh } from './refresh-pause.tsx';

/**
 * The owner of a lead (mockup "Owner and stage"): Unassigned and the client's active users (R16). Assigning is one call
 * and one audit row; an owner who can no longer be chosen (disabled, or a manager from before R16) still shows as the current owner until it is changed.
 */
export function OwnerSelect({
  leadId,
  projectId,
  ownerId,
  ownerName,
  owners,
}: {
  leadId: string;
  projectId: string;
  ownerId: string | null;
  ownerName: string | null;
  owners: readonly { id: string; name: string }[];
}) {
  const t = useTranslations('leads');
  const tErr = useTranslations('errors');
  const router = useRouter();
  const { toast } = useToast();
  // A plain counter, not a transition: a transition would keep the select disabled until the page refresh lands.
  const [busy, setBusy] = useState(0);
  usePauseRefresh(busy > 0);
  const overlay = useLeadPatch();

  const current =
    ownerId && !owners.some((o) => o.id === ownerId)
      ? { id: ownerId, name: ownerName ?? '' }
      : null;
  const options = [
    { value: '', label: t('owner.unassigned') },
    ...(current ? [{ value: current.id, label: current.name }] : []),
    ...owners.map((o) => ({ value: o.id, label: o.name })),
  ];

  const change = async (value: string) => {
    overlay.patch(leadId, undefined, {
      ownerId: value || null,
      ownerName: owners.find((o) => o.id === value)?.name ?? null,
    });
    setBusy((n) => n + 1);
    try {
      const res = await assignLead({ projectId, leadId, ownerId: value || null });
      if (!res.ok) {
        overlay.revert(leadId);
        toast(
          tErr(res.error.code, {
            minutes: Math.max(1, Math.ceil((res.error.retryAfterSec ?? 60) / 60)),
          }),
          { tone: 'error' },
        );
        return;
      }
      const name = res.data.lead.ownerName;
      toast(name ? t('toast.assigned', { name }) : t('toast.unassigned'));
      router.refresh();
    } finally {
      setBusy((n) => n - 1);
    }
  };

  // The section above already titles it "Owner": the select only needs a name for screen readers.
  return (
    <Select
      aria-label={t('owner.label')}
      value={ownerId ?? ''}
      onValueChange={(v) => void change(v)}
      options={options}
    />
  );
}
