import { useTranslations } from 'next-intl';
import type { TicketStatus } from '../../contracts/tickets.ts';
import { Chip } from '../ui/chip.tsx';

/** Open = Mist outline, In progress = Blue dot, Resolved = a check. Always with the word. */
export function TicketStatusChip({ status }: { status: TicketStatus }) {
  const t = useTranslations('tickets.status');
  if (status === 'resolved')
    return (
      <Chip tone="ok" icon="check">
        {t(status)}
      </Chip>
    );
  return <Chip tone={status === 'open' ? 'new' : 'ok'}>{t(status)}</Chip>;
}
