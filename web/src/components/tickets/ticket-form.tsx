'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { createTicket } from '../../lib/actions/tickets.ts';
import { TICKET_MESSAGE_MAX, TICKET_SUBJECT_MAX, TICKET_SUBJECT_MIN } from '../../lib/constants.ts';
import { Button } from '../ui/button.tsx';
import { Field } from '../ui/field.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

/** Visible characters only: the api tidies spaces and drops control characters. */
const visible = (s: string) => s.replace(/[\p{C}\s]+/gu, '');

/**
 * New ticket (R19, client users). It stays mounted while closed, so a failed or closed form keeps its text. The request
 * id changes only after a ticket was sent: sending again after an error never makes a second ticket. When the first try
 * was saved after all and the text changed since, the form says so and keeps the new text.
 */
export function TicketForm({
  open,
  onOpenChange,
  projectId,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onSent: () => void;
}) {
  const t = useTranslations('tickets.form');
  const tToast = useTranslations('tickets.toast');
  const fail = useErrorToast();
  const { toast } = useToast();
  const requestId = useRef<string>(crypto.randomUUID());
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [earlierSent, setEarlierSent] = useState(false);

  const subjectOk = subject.trim().length >= TICKET_SUBJECT_MIN;
  const ready = subjectOk && message.trim().length > 0;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const res = await createTicket({
      projectId,
      clientRequestId: requestId.current,
      subject: subject.trim(),
      message: message.trim(),
    }).catch(() => ({ ok: false as const, error: { code: 'INTERNAL' as const } }));
    setBusy(false);
    if (!res.ok) {
      fail(res.error);
      return;
    }
    requestId.current = crypto.randomUUID();
    const saved = res.data;
    if (
      visible(saved.ticket.subject) !== visible(subject) ||
      visible(saved.message) !== visible(message)
    ) {
      setEarlierSent(true);
      onSent();
      return;
    }
    setEarlierSent(false);
    setSubject('');
    setMessage('');
    setTouched(false);
    toast(tToast('sent'));
    onOpenChange(false);
    onSent();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={submit}>
            {busy ? t('sending') : t('send')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p role="alert" className="text-role-ink empty:hidden">
          {earlierSent ? t('earlierSent') : null}
        </p>
        <Field
          label={t('subject')}
          error={touched && subject !== '' && !subjectOk ? t('subjectShort') : undefined}
        >
          <Input
            value={subject}
            required
            maxLength={TICKET_SUBJECT_MAX}
            onChange={(e) => setSubject(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </Field>
        <Field label={t('message')} hint={t('messageHint')}>
          <Textarea
            value={message}
            required
            rows={6}
            maxLength={TICKET_MESSAGE_MAX}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
