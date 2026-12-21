'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard, HubPlatform, StartConnectResponse } from '../../contracts/hub.ts';
import type { WaNumbersResponse } from '../../contracts/whatsapp.ts';
import { startConnect } from '../../lib/actions/hub.ts';
import { cx } from '../../lib/cx.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { OAUTH_PLATFORMS, oauthPlatform } from '../../lib/oauth-cookie.ts';
import { SourceMark } from '../leads/source-badge.tsx';
import { useProject } from '../shell/project-context.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { useToast } from '../ui/toast.tsx';
import { LEAD_SOURCE_STEPS, type LeadSource } from './lead-source-steps.tsx';
import { useIntegrationError } from './use-integration-error.ts';
import { WaNumberList } from './wa-number-list.tsx';

const DeleteNumberDialog = dynamic(() =>
  import('./delete-number-dialog.tsx').then((m) => m.DeleteNumberDialog),
);
const DisconnectDialog = dynamic(() =>
  import('./disconnect-dialog.tsx').then((m) => m.DisconnectDialog),
);
const ConnectWizard = dynamic(() => import('./wizard.tsx').then((m) => m.ConnectWizard));

const HEALTH: Record<HealthState, ChipTone> = {
  connected: 'ok',
  needs_attention: 'warn',
  broken: 'bad',
  not_connected: 'off',
};

// The order of the cards: the channels in use first, then the ones still waiting for platform access.
const ORDER: HubPlatform[] = [
  'whatsapp',
  'meta',
  'google',
  'website',
  'csv',
  'tiktok',
  'linkedin',
  'snapchat',
];
// Connectors that are not open yet: the card is greyed out behind a label and cannot be used. The other connectors
// (the website form and the CSV import) work.
const MASK: Partial<Record<HubPlatform, 'development' | 'soon'>> = {};

// Connectors the api can take apart (L6, R4). WhatsApp disconnects from the number row, not this list.
const DISCONNECTABLE: HubPlatform[] = ['meta', 'snapchat', 'google', 'tiktok', 'linkedin'];

// One sign-in, two products named on the card. Marks are the existing platform glyphs.
const COVERS = {
  meta: [
    { mark: 'facebook' as const, label: 'hub.covers.facebook' as const },
    { mark: 'instagram' as const, label: 'hub.covers.instagram' as const },
  ],
  google: [
    { mark: 'googleAds' as const, label: 'hub.covers.googleAds' as const },
    { mark: 'youtube' as const, label: 'hub.covers.youtube' as const },
  ],
};

// The connectors that work come first, then the ones behind a label; each group keeps ORDER.
const rank = (platform: HubPlatform) => {
  const i = ORDER.indexOf(platform);
  return (MASK[platform] ? ORDER.length : 0) + (i === -1 ? ORDER.length : i);
};

/**
 * A Meta, Google or TikTok sign-in that came back but whose setup was not finished (Page, forms or fields still to do).
 * It is remembered in this browser, per client, until the wizard reaches Done, and the card then offers Continue.
 * Coming back from the sign-in opens the wizard at its second step by itself (the person has just asked for it). Opening
 * the tab later, or reloading, opens nothing: the card offers Continue instead, so a dialog is never thrown at the person.
 */
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const pendingKey = (projectId: string, platform: HubPlatform) =>
  `sharkx:connect-pending:${projectId}:${platform}`;
const PENDING_PLATFORMS: HubPlatform[] = [...OAUTH_PLATFORMS];
function readPending(projectId: string): HubPlatform[] {
  try {
    return PENDING_PLATFORMS.filter((platform) => {
      const at = Number(window.localStorage.getItem(pendingKey(projectId, platform)));
      return at > 0 && Date.now() - at < PENDING_TTL_MS;
    });
  } catch {
    return [];
  }
}
function writePending(projectId: string, platform: HubPlatform, on: boolean) {
  try {
    if (on) window.localStorage.setItem(pendingKey(projectId, platform), String(Date.now()));
    else window.localStorage.removeItem(pendingKey(projectId, platform));
  } catch {
    // Storage can be off (private mode): the card then simply offers Connect again.
  }
}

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
  canDeleteNumbers = false,
}: {
  projectId: string;
  cards: HubCard[];
  numbers: WaNumbersResponse;
  meta: Meta | null;
  nonce?: string;
  scriptOrigin: string;
  /** Back from a sign-in: the wizard opens at its second step; closing it leaves the card offering Continue. */
  resume?: LeadSource | null;
  /** Why the sign-in did not finish (`?error=` from the callback). */
  error?: string | null;
  /** R7: staff only (the api refuses a client user); hides the Delete button on each number. */
  canDeleteNumbers?: boolean;
}) {
  const t = useTranslations('integrations');
  const format = useProjectFormat();
  const { timezone } = useProject();
  const toast = useIntegrationError();
  const { toast: note } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState<HubPlatform | null>(null);
  const [resumed, setResumed] = useState(false);
  const [pending, setPending] = useState<HubPlatform[]>([]);
  const [started, setStarted] = useState<StartConnectResponse | null>(null);
  // The Connect button that opened the dialog gets the focus back on close. The button is disabled while the
  // connect starts, and a disabled button can drop focus, so it is remembered here and not read at open time.
  const opener = useRef<HTMLElement | null>(null);
  const [starting, setStarting] = useState<HubPlatform | null>(null);
  const [disconnecting, setDisconnecting] = useState<HubPlatform | null>(null);
  const [waNumber, setWaNumber] = useState<{
    id: string;
    label: string | null;
    last4: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<{
    id: string;
    label: string | null;
    last4: string;
  } | null>(null);
  // Where focus goes when the confirm dialog closes: the Disconnect button, or after a success the card's main button.
  const disconnectOpener = useRef<HTMLElement | null>(null);
  const shownError = useRef<string | null>(null);
  // A ref, not only state: two clicks in one tick must start one connect, and one fresh sign-in.
  const busyStart = useRef(false);
  // Read what was left unfinished, and take in a sign-in that has just come back (then clean the address, so a
  // reload or a return to this tab does not repeat it).
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per arriving page
  useEffect(() => {
    if (resume) {
      writePending(projectId, resume, true);
      // No toast: the dialog is the answer, and a toast on top of it would take the first Esc.
      router.replace(pathname);
      // Straight on to choosing the Page. The card's button gets the focus back when the dialog closes.
      opener.current = document.querySelector<HTMLElement>(`[data-hub-primary="${resume}"]`);
      setStarted(null);
      setResumed(true);
      setOpen(resume);
    }
    setPending(readPending(projectId));
  }, []);
  useEffect(() => {
    if (!error || shownError.current === error) return;
    shownError.current = error; // once per arriving url, whatever re-renders follow
    note(t.has(`reason.${error}`) ? t(`reason.${error}`) : t('source.failed'), { tone: 'error' });
    // Then clean the address, so a reload, the Back button or a link to this screen does not bring the error back.
    router.replace(pathname);
  }, [error, note, t, router, pathname]);
  const ordered = useMemo(
    () => [...cards].sort((a, b) => rank(a.platform) - rank(b.platform)),
    [cards],
  );
  const begin = (platform: HubPlatform, from?: HTMLElement) => {
    if (starting || busyStart.current) return;
    busyStart.current = true;
    if (from) opener.current = from;
    // A new connect starts from the sign-in again, so an unfinished one is let go.
    writePending(projectId, platform, false);
    setPending(readPending(projectId));
    // The dialog opens at once with its own loading skeleton; only that block waits, not the page.
    setStarted(null);
    setResumed(false);
    setOpen(platform);
    setStarting(platform);
    void startConnect({ projectId, platform }).then((res) => {
      busyStart.current = false;
      setStarting(null);
      if (!res.ok) {
        setOpen(null);
        toast(res.error);
        return;
      }
      setStarted(res.data);
    });
  };
  // A resumed dialog whose stored sign-in is gone (or that holds no sign-in link): get a fresh one and go to the platform.
  // The unfinished marker stays; the return from the platform sets it again.
  const signInAgain = async (platform: HubPlatform) => {
    if (busyStart.current) return;
    busyStart.current = true;
    const res = await startConnect({ projectId, platform });
    if (!res.ok) {
      busyStart.current = false;
      toast(res.error);
      return;
    }
    if (res.data.oauthUrl) window.location.assign(res.data.oauthUrl);
    else busyStart.current = false;
  };
  const carryOn = (platform: HubPlatform, from: HTMLElement) => {
    opener.current = from;
    setStarted(null);
    setResumed(true);
    setOpen(platform);
  };

  return (
    <>
      <ul className="m-0 grid list-none grid-cols-1 items-stretch gap-4 p-0 desk:grid-cols-2">
        {ordered.map((card, index) => {
          const awaiting = card.reasonKey === 'awaiting';
          // The note explains a Connect that is off, so it belongs to a card that is not connected yet.
          const mask = MASK[card.platform];
          const explain = awaiting && card.status === 'not_connected' && !mask;
          const unfinished = pending.includes(card.platform) && !mask;
          // Connect and Continue are the red buttons; everything else on a card is the outlined one.
          const red = unfinished || card.status === 'not_connected';
          // A CSV import is a one-off file, not a link to an account: it is never "connected" or "reconnected".
          const label =
            card.platform === 'csv'
              ? t('hub.importLeads')
              : unfinished
                ? t('hub.continue')
                : card.status === 'not_connected'
                  ? // A website form is not one link to one account: one snippet, any number of sites.
                    t(card.platform === 'website' ? 'hub.setUp' : 'hub.connect')
                  : card.platform === 'website'
                    ? t('hub.addNew')
                    : // WhatsApp holds many numbers: the button adds one and leaves the others as they are. Reconnecting a
                      // single number is the button on its own row.
                      card.platform === 'whatsapp'
                      ? t('hub.addNumber')
                      : oauthPlatform(card.platform) && card.status === 'connected'
                        ? t('hub.change')
                        : t('hub.reconnect');
          return (
            // WhatsApp grows with its numbers, so it takes the whole top row. The other connectors share the grid below it
            // and stay the same height as each other.
            <li
              key={card.platform}
              className={cx(
                'flex min-w-0 w-full',
                card.platform === 'whatsapp' && 'desk:col-span-2',
              )}
            >
              <Card className="relative flex h-full w-full min-w-0 flex-col gap-3 overflow-hidden">
                {mask ? (
                  <span className="absolute inset-0 z-20 grid place-items-center rounded-card bg-role-panel/60">
                    <span className="font-heading text-section text-role-ink">
                      {t(`hub.mask.${mask}`)}
                    </span>
                  </span>
                ) : null}
                <div className="flex min-w-0 items-start gap-x-4" inert={mask ? true : undefined}>
                  <div className="flex shrink-0 items-center gap-3">
                    <SourceMark source={card.platform} size={44} />
                    <div className="min-w-0">
                      <h2 className="truncate font-heading text-section text-role-ink">
                        {t(`platform.${card.platform}`)}
                      </h2>
                      <p className="text-label text-role-ink-muted">
                        {card.platform === 'whatsapp'
                          ? t('hub.kind.messaging')
                          : t('hub.kind.leads')}
                      </p>
                    </div>
                  </div>
                  {card.platform === 'meta' || card.platform === 'google' ? (
                    <div className="ms-auto flex min-w-0 flex-1 flex-col items-end gap-1 text-end">
                      <p className="yan-label m-0 text-[11px] text-role-ink-muted">
                        {t('hub.covers.label')}
                      </p>
                      <p className="m-0 flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
                        {COVERS[card.platform].map((item, i) => (
                          <span key={item.mark} className="inline-flex items-center gap-2">
                            {i > 0 ? (
                              <span aria-hidden="true" className="text-role-ink-muted">
                                +
                              </span>
                            ) : null}
                            <SourceMark source={item.mark} />
                            <span className="text-body text-role-ink">{t(item.label)}</span>
                          </span>
                        ))}
                      </p>
                      <p className="m-0 text-label text-role-ink-muted">
                        {t(`hub.covers.${card.platform}`)}
                      </p>
                    </div>
                  ) : null}
                </div>
                <span
                  className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
                  inert={mask ? true : undefined}
                >
                  <Chip tone={HEALTH[card.status]}>{t(`health.${card.status}`)}</Chip>
                  {unfinished ? <Chip tone="warn">{t('hub.unfinished')}</Chip> : null}
                  {explain || card.release === 'fixture' ? null : (
                    <Chip tone="tag">{t(`release.${card.release}`)}</Chip>
                  )}
                </span>
                <dl
                  inert={mask ? true : undefined}
                  className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-body"
                >
                  {card.accountLabel ? (
                    <>
                      <dt className="text-role-ink-muted">{t('hub.account')}</dt>
                      <dd className="m-0 min-w-0 truncate text-role-ink">{card.accountLabel}</dd>
                    </>
                  ) : null}
                  <dt className="text-role-ink-muted">{t('hub.lastDataLabel')}</dt>
                  <dd className="m-0 text-role-ink">
                    {card.lastDataAt ? format.ago(card.lastDataAt) : t('hub.noDataShort')}
                  </dd>
                </dl>
                {explain ? (
                  <p className="rounded-btn bg-role-hover px-3 py-2 text-label text-role-ink-muted">
                    {t('reason.awaiting')}
                  </p>
                ) : null}
                {!explain && card.note && t.has(`note.${card.note}`) ? (
                  <p className="rounded-btn bg-role-hover px-3 py-2 text-label text-role-ink-muted">
                    {t(`note.${card.note}`)}
                  </p>
                ) : null}
                {card.platform === 'whatsapp' && numbers.numbers.length > 0 && !mask ? (
                  <div inert={mask ? true : undefined}>
                    <WaNumberList
                      numbers={numbers.numbers}
                      timeZone={timezone}
                      onReconnect={card.connectEnabled ? () => begin('whatsapp') : undefined}
                      onDelete={
                        canDeleteNumbers
                          ? (n, opener) => {
                              disconnectOpener.current = opener;
                              setDeleting({
                                id: n.id,
                                label: n.label,
                                last4: n.phoneE164.replace(/\D/g, '').slice(-4),
                              });
                            }
                          : undefined
                      }
                      onDisconnect={(n, opener) => {
                        disconnectOpener.current = opener;
                        const digits = n.phoneE164.replace(/\D/g, '');
                        setWaNumber({
                          id: n.id,
                          label: n.label,
                          last4: digits.slice(-4),
                        });
                        setDisconnecting('whatsapp');
                      }}
                    />
                  </div>
                ) : null}
                <div className="mt-auto flex flex-wrap justify-end gap-3">
                  {DISCONNECTABLE.includes(card.platform) &&
                  !mask &&
                  (card.status !== 'not_connected' || unfinished) ? (
                    <Button
                      disabled={starting !== null}
                      onClick={(e) => {
                        disconnectOpener.current = e.currentTarget;
                        setWaNumber(null);
                        setDisconnecting(card.platform);
                      }}
                    >
                      {t('disconnect.button')}
                    </Button>
                  ) : null}
                  <Button
                    data-hub-primary={card.platform}
                    data-tour={label === t('hub.connect') ? 'integrations.connect' : undefined}
                    variant={red ? 'primary' : 'secondary'}
                    loading={starting === card.platform && !open}
                    disabled={!card.connectEnabled || Boolean(mask) || starting !== null}
                    onClick={(e) =>
                      unfinished
                        ? carryOn(card.platform, e.currentTarget)
                        : begin(card.platform, e.currentTarget)
                    }
                  >
                    {label}
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {disconnecting ? (
        <DisconnectDialog
          projectId={projectId}
          platform={disconnecting}
          returnFocusTo={disconnectOpener}
          numberId={waNumber?.id}
          label={waNumber?.label}
          last4={waNumber?.last4}
          onClose={() => {
            setWaNumber(null);
            setDisconnecting(null);
          }}
          onDisconnected={() => {
            // The Disconnect button leaves the card now, so focus moves to the card's main button (Connect).
            disconnectOpener.current = document.querySelector<HTMLElement>(
              `[data-hub-primary="${disconnecting}"]`,
            );
            writePending(projectId, disconnecting, false);
            setPending(readPending(projectId));
            setWaNumber(null);
            setDisconnecting(null);
            router.refresh();
          }}
        />
      ) : null}
      {deleting ? (
        <DeleteNumberDialog
          projectId={projectId}
          numberId={deleting.id}
          label={deleting.label}
          last4={deleting.last4}
          returnFocusTo={disconnectOpener}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            // The row is gone, so focus goes to the card's main button.
            disconnectOpener.current = document.querySelector<HTMLElement>(
              '[data-hub-primary="whatsapp"]',
            );
            setDeleting(null);
            router.refresh();
          }}
        />
      ) : null}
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
          returnFocusTo={opener}
          platform={open}
          meta={meta}
          nonce={nonce}
          scriptOrigin={scriptOrigin}
          numbers={numbers.numbers}
          started={started}
          loading={starting === open}
          onSignInAgain={() => signInAgain(open)}
          onFinished={() => {
            writePending(projectId, open, false);
            setPending(readPending(projectId));
          }}
          {...(resumed ? { initialSteps: [...LEAD_SOURCE_STEPS], initialIndex: 1 } : {})}
        />
      ) : null}
    </>
  );
}
