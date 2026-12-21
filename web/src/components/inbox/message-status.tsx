'use client';

import { useTranslations } from 'next-intl';
import type { WaMessageStatus } from '../../contracts/whatsapp.ts';
import { Icon } from '../ui/icons.tsx';

// R8: the delivery mark of a message staff sent from the CRM. Clock = sending, one tick = sent, two ticks = delivered, two
// ticks in the accent colour = read, a warning = not sent. The word is read by screen readers and shown on hover.
function Tick({ double, className }: { double: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {double ? (
        <>
          <path d="m2 12.5 4.5 4.5L15 7.5" />
          <path d="m9.5 15.5 1.5 1.5L21 7.5" />
        </>
      ) : (
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      )}
    </svg>
  );
}

export function MessageStatus({ status }: { status: WaMessageStatus }) {
  const t = useTranslations('inbox.thread.status');
  return (
    <span
      className={
        status === 'read'
          ? 'inline-flex items-center text-role-accent'
          : status === 'failed'
            ? 'inline-flex items-center text-role-danger'
            : 'inline-flex items-center'
      }
      title={t(status)}
    >
      {status === 'pending' ? (
        <Icon name="clock" size="sm" />
      ) : status === 'failed' ? (
        <Icon name="alert" size="sm" />
      ) : (
        <Tick double={status === 'delivered' || status === 'read'} />
      )}
      <span className="sr-only">{t(status)}</span>
    </span>
  );
}
