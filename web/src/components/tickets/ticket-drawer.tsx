'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import type { TicketDetail, TicketStatus } from '../../contracts/tickets.ts';
import { setTicketStatus } from '../../lib/actions/tickets.ts';
import { TICKET_STATUSES } from '../../lib/constants.ts';
import { UserText } from '../ui/bidi.tsx';
import { Drawer } from '../ui/drawer.tsx';
import { Field } from '../ui/field.tsx';
import { Select } from '../ui/select.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { TicketStatusChip } from './ticket-status-chip.tsx';

/** One ticket (`?ticket=`). A client user reads it; staff also change its status, saved as soon as it is chosen. */
export function TicketDrawer({
  detail,
  when,
  onClose,
  onMarked,
}: {
  detail: TicketDetail;
  when: (iso: string) => string;
  onClose: () => void;
  onMarked: () => void;
}) {
  const t = useTranslations('tickets.drawer');
  const tList = useTranslations('tickets');
  const { toast } = useToast();
  const fail = useErrorToast();
  const { ticket } = detail;
  // What was just chosen, until the server's own answer arrives with the refreshed page.
  const [chosen, setChosen] = useState<TicketStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const status = chosen ?? ticket.status;
  // biome-ignore lint/correctness/useExhaustiveDependencies: clears the choice when the saved ticket changes
  useEffect(() => setChosen(null), [ticket.status, ticket.statusChangedAt]);

  const mark = async (next: TicketStatus) => {
    if (busy || next === status) return;
    setChosen(next);
    setBusy(true);
    const res = await setTicketStatus({
      id: ticket.id,
      projectId: ticket.projectId,
      status: next,
    }).catch(() => ({ ok: false as const, error: { code: 'INTERNAL' as const } }));
    setBusy(false);
    if (!res.ok) {
      setChosen(null);
      fail(res.error);
      return;
    }
    toast(tList(`toast.marked.${next}`));
    onMarked();
  };

  const changedAt = ticket.statusChangedAt;
  const changedBy = detail.view === 'staff' ? detail.statusChangedByName : null;

  return (
    <Drawer
      open
      onOpenChange={(open) => !open && onClose()}
      title={ticket.subject}
      subtitle={
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <TicketStatusChip status={status} />
          <span className="text-label text-role-ink-muted">
            <UserText>
              {t('raised', {
                name: ticket.createdByName ?? tList('formerUser'),
                when: when(ticket.createdAt),
              })}
            </UserText>
          </span>
          {detail.view === 'staff' ? (
            <span className="text-label text-role-ink-muted">
              <UserText>{ticket.projectName}</UserText>
            </span>
          ) : null}
        </div>
      }
    >
      {detail.view === 'staff' ? (
        <Field label={t('status')}>
          <Select
            value={status}
            disabled={busy}
            onValueChange={(v) => void mark(v as TicketStatus)}
            options={TICKET_STATUSES.map((s) => ({ value: s, label: tList(`status.${s}`) }))}
          />
        </Field>
      ) : null}
      {changedAt ? (
        <p className="text-label text-role-ink-muted">
          <UserText>
            {changedBy
              ? t('changedBy', { name: changedBy, when: when(changedAt) })
              : t('changed', { when: when(changedAt) })}
          </UserText>
        </p>
      ) : null}
      <section>
        <h3 className="mb-2.5 font-label text-body">{t('message')}</h3>
        <p className="whitespace-pre-wrap break-words">
          <UserText>{detail.message}</UserText>
        </p>
      </section>
    </Drawer>
  );
}
