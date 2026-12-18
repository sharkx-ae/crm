'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { HealthState } from '../../contracts/common.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { createFormat } from '../../lib/i18n/format.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import { Phone } from '../ui/bidi.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Table, Td, Th } from '../ui/table.tsx';

const PILL: Record<Exclude<HealthState, 'connected'>, ChipTone> = {
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};

/**
 * The project's WhatsApp numbers. A health pill appears only when the number is not connected. Reconnect is a
 * secondary (black outline) button: the view's one red button stays "Connect a WhatsApp number". It opens the
 * existing QR step.
 */
export function WaNumberList({
  numbers,
  timeZone,
  onReconnect,
  onDisconnect,
  onDelete,
}: {
  numbers: WaNumber[];
  timeZone: string;
  /** Opens the QR step. Absent (or while Meta is not ready) the button stays disabled. */
  onReconnect?: () => void;
  /** Opens the confirm dialog for this number. Hidden when the number is already not connected. */
  onDisconnect?: (number: WaNumber, opener: HTMLElement) => void;
  /** R7: opens the Delete confirmation. Absent for a client user: deleting also removes people, which is staff only. */
  onDelete?: (number: WaNumber, opener: HTMLElement) => void;
}) {
  const t = useTranslations('integrations.whatsapp');
  const tHub = useTranslations('integrations');
  const locale = useLocale() as Locale;
  const format = createFormat({ locale, timeZone });

  if (numbers.length === 0) {
    return (
      <Card>
        <EmptyState title={t('table.empty')} body={t('table.emptyBody')} />
      </Card>
    );
  }
  return (
    <Card flush>
      <Table aria-label={t('table.caption')}>
        <thead>
          <tr>
            <Th>{t('table.number')}</Th>
            <Th>{t('table.label')}</Th>
            <Th>{t('table.sync')}</Th>
            <Th>{t('table.status')}</Th>
            <Th>{t('table.connected')}</Th>
          </tr>
        </thead>
        <tbody>
          {numbers.map((n) => (
            <tr key={n.id}>
              <Td strong>
                <Phone>{n.phoneE164}</Phone>
              </Td>
              <Td>{n.label ?? format.date(null)}</Td>
              <Td>{t(`sync.${n.syncState}`, { pct: n.syncPct })}</Td>
              <Td>
                <div className="flex flex-col items-start gap-1">
                  {n.health === 'connected' ? null : (
                    <Chip tone={PILL[n.health]}>{t(`health.${n.health}`)}</Chip>
                  )}
                  {n.healthReason ? (
                    <p className="text-start text-label text-role-ink-muted">
                      {t(`healthReason.${n.healthReason}`)}
                    </p>
                  ) : null}
                  {n.health !== 'not_connected' && onDisconnect ? (
                    <Button size="sm" onClick={(e) => onDisconnect(n, e.currentTarget)}>
                      {tHub('disconnect.button')}
                    </Button>
                  ) : null}
                  {onDelete ? (
                    <Button
                      size="sm"
                      className="border-role-danger text-role-danger"
                      onClick={(e) => onDelete(n, e.currentTarget)}
                    >
                      {t('delete.button')}
                    </Button>
                  ) : null}
                  {n.needsReconnect ? (
                    <Button size="sm" icon="qr" disabled={!onReconnect} onClick={onReconnect}>
                      {t('reconnect')}
                    </Button>
                  ) : null}
                </div>
              </Td>
              <Td>{format.date(n.onboardedAt)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {numbers.some((n) => n.needsReconnect) ? (
        <p className="px-4 py-3 text-start text-label text-role-ink-muted">{t('reconnectHint')}</p>
      ) : null}
    </Card>
  );
}
