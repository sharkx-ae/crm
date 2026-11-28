'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard, HubPlatform, StartConnectResponse } from '../../contracts/hub.ts';
import type { WaNumbersResponse } from '../../contracts/whatsapp.ts';
import { startConnect } from '../../lib/actions/hub.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { useProject } from '../shell/project-context.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { useToast } from '../ui/toast.tsx';
import { LEAD_SOURCE_STEPS, type LeadSource } from './lead-source-steps.tsx';
import { PlatformIcon } from './platform-icon.tsx';
import { WaNumberList } from './wa-number-list.tsx';
import { ConnectWizard, useIntegrationError } from './wizard.tsx';

const HEALTH: Record<HealthState, ChipTone> = {
  connected: 'ok',
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};

type Meta = { appId: string; configId: string; graphVersion: string };

export function HubGrid({
  projectId,
  cards,
  numbers,
  meta,
  nonce,
  scriptOrigin,
  resume = null,
  error = null,
}: {
  projectId: string;
  cards: HubCard[];
  numbers: WaNumbersResponse;
  meta: Meta | null;
  nonce?: string;
  scriptOrigin: string;
  /** Back from Facebook or Google sign-in: reopen that wizard at its choose step. */
  resume?: LeadSource | null;
  /** Why the sign-in did not finish (`?error=` from the callback). */
  error?: string | null;
}) {
  const t = useTranslations('integrations');
  const format = useProjectFormat();
  const { timezone } = useProject();
  const toast = useIntegrationError();
  const { toast: note } = useToast();
  const [open, setOpen] = useState<HubPlatform | null>(resume);
  const [resumed, setResumed] = useState(resume !== null);
  const [started, setStarted] = useState<StartConnectResponse | null>(null);
  const shownError = useRef<string | null>(null);
  useEffect(() => {
    if (!error || shownError.current === error) return;
    shownError.current = error; // once per arriving url, whatever re-renders follow
    note(t.has(`reason.${error}`) ? t(`reason.${error}`) : t('source.failed'), { tone: 'error' });
  }, [error, note, t]);
  const primary = cards.findIndex((card) => card.connectEnabled);
  const begin = (platform: HubPlatform) => {
    void startConnect({ projectId, platform }).then((res) => {
      if (!res.ok) {
        toast(res.error);
        return;
      }
      setStarted(res.data);
      setOpen(platform);
    });
  };

  return (
    <>
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 desk:grid-cols-2">
        {cards.map((card, index) => (
          <li key={card.platform}>
            <Card className="flex h-full flex-col gap-3">
              <div className="flex items-center gap-3">
                <PlatformIcon platform={card.platform} className="h-6 w-6 text-sx-black" />
                <h2 className="font-heading text-section text-sx-black">
                  {t(`platform.${card.platform}`)}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Chip tone={HEALTH[card.status]}>{t(`health.${card.status}`)}</Chip>
                <Chip tone="tag">{t(`release.${card.release}`)}</Chip>
              </div>
              {card.accountLabel ? (
                <p className="text-sx-muted">
                  {t('hub.account')}: <span className="text-sx-black">{card.accountLabel}</span>
                </p>
              ) : null}
              <p className="text-label text-sx-muted">
                {card.lastDataAt
                  ? t('hub.lastData', { when: format.ago(card.lastDataAt) })
                  : t('hub.noData')}
              </p>
              {card.reasonKey === 'awaiting' ? (
                <p className="text-sx-muted">{t('reason.awaiting')}</p>
              ) : null}
              {card.platform === 'whatsapp' && numbers.numbers.length > 0 ? (
                <WaNumberList
                  numbers={numbers.numbers}
                  timeZone={timezone}
                  onReconnect={card.connectEnabled ? () => begin('whatsapp') : undefined}
                />
              ) : null}
              <div className="mt-auto">
                <Button
                  variant={index === primary ? 'primary' : 'secondary'}
                  disabled={!card.connectEnabled}
                  onClick={() => begin(card.platform)}
                >
                  {card.status === 'not_connected' ? t('hub.connect') : t('hub.reconnect')}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {open ? (
        <ConnectWizard
          open
          onOpenChange={(next) => {
            if (!next) {
              setOpen(null);
              setStarted(null);
              setResumed(false);
            }
          }}
          projectId={projectId}
          platform={open}
          meta={meta}
          nonce={nonce}
          scriptOrigin={scriptOrigin}
          numbers={numbers.numbers}
          started={started}
          {...(resumed ? { initialSteps: [...LEAD_SOURCE_STEPS], initialIndex: 1 } : {})}
        />
      ) : null}
    </>
  );
}
