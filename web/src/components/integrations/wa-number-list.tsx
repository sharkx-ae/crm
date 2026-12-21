'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { HealthState } from '../../contracts/common.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { createFormat } from '../../lib/i18n/format.ts';
import type { Locale } from '../../lib/i18n/routing.ts';
import { Phone } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Popover } from '../ui/popover.tsx';

const PILL: Record<HealthState, ChipTone> = {
  connected: 'ok',
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};

/**
 * The project's WhatsApp numbers. Each number is a card, so nothing scrolls sideways: the status label (Connected, Needs attention, Broken, Not connected) sits beside the number, the connected date under it, and Disconnect, Delete and Reconnect share one line. Reconnect is a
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
    <div>
      <ul
        aria-label={t('table.caption')}
        className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2"
      >
        {numbers.map((n) => (
          <li
            key={n.id}
            aria-label={n.phoneE164}
            className="flex min-w-0 flex-col gap-3 rounded-field border border-role-line p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="font-semibold text-role-ink">
                  <Phone>{n.phoneE164}</Phone>
                </p>
                <p className="text-label text-role-ink-muted">
                  {t('table.connectedOn', { date: format.date(n.onboardedAt) })}
                </p>
              </div>
              <Chip tone={PILL[n.health]}>{t(`health.${n.health}`)}</Chip>
            </div>
            {n.healthReason ? (
              <p className="text-start text-label text-role-ink-muted">
                {t(`healthReason.${n.healthReason}`)}
              </p>
            ) : null}
            <dl className="grid grid-cols-2 gap-3 text-body">
              <div className="min-w-0">
                <dt className="text-label text-role-ink-muted">{t('table.label')}</dt>
                <dd className="break-words text-role-ink">{n.label ?? format.date(null)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-role-ink-muted">{t('table.sync')}</dt>
                <dd className="text-role-ink">{t(`sync.${n.syncState}`, { pct: n.syncPct })}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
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
                <>
                  <Button size="sm" icon="qr" disabled={!onReconnect} onClick={onReconnect}>
                    {t('reconnect')}
                  </Button>
                  <Popover
                    align="start"
                    label={t('reconnectHelp')}
                    trigger={<IconButton label={t('reconnectHelp')} icon="info" />}
                  >
                    <p className="m-0 max-w-64 text-start text-label">{t('reconnectHint')}</p>
                  </Popover>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
