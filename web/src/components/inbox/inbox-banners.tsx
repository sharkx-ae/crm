'use client';

import { useTranslations } from 'next-intl';
import type { InboxNumber, InboxSummary } from '../../contracts/inbox.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { routePath } from '../../lib/nav/routes.ts';
import { Button } from '../ui/button.tsx';

const MAX_SHOWN = 3;

function numberLabel(n: InboxNumber): string {
  return n.label?.trim() || n.phoneE164;
}

/** Sync progress and reconnect callouts above the inbox grid. At most 3 numbers, then "and n more". */
export function InboxBanners({
  summary,
  projectId,
}: {
  summary: InboxSummary | null;
  projectId: string;
}) {
  const t = useTranslations('inbox.banner');
  const tHealth = useTranslations('integrations.whatsapp.health');
  const tReason = useTranslations('integrations.whatsapp.healthReason');
  if (!summary) return null;

  const syncing = summary.numbers.filter((n) => n.syncState === 'syncing');
  const missed = summary.numbers.filter((n) => n.syncState === 'missed');
  const declined = summary.numbers.filter((n) => n.syncState === 'declined');
  const unhealthy = summary.numbers.filter((n) => n.health !== 'connected' || n.needsReconnect);

  const lines: string[] = [];
  for (const n of syncing.slice(0, MAX_SHOWN)) {
    lines.push(t('syncing', { number: numberLabel(n), pct: n.syncPct }));
  }
  for (const n of missed.slice(0, MAX_SHOWN)) {
    lines.push(t('missed', { number: numberLabel(n) }));
  }
  for (const n of declined.slice(0, MAX_SHOWN)) {
    lines.push(t('declined', { number: numberLabel(n) }));
  }
  const reasonBits = unhealthy
    .filter((n) => n.health !== 'connected')
    .slice(0, MAX_SHOWN)
    .map((n) => {
      const health = tHealth(n.health);
      const reason = n.healthReason ? tReason(n.healthReason) : health;
      return `${numberLabel(n)}: ${reason}`;
    });
  for (const bit of reasonBits) {
    if (!lines.includes(bit)) lines.push(bit);
  }

  const overflow =
    syncing.length + missed.length + declined.length + unhealthy.length > MAX_SHOWN
      ? Math.max(
          0,
          syncing.length +
            missed.length +
            declined.length +
            unhealthy.filter((n) => n.health !== 'connected').length -
            MAX_SHOWN,
        )
      : 0;

  if (lines.length === 0) return null;

  const showFix = unhealthy.some((n) => n.needsReconnect || n.health !== 'connected');

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-btn bg-role-accent-soft px-4 py-3">
      <div className="min-w-0 text-start text-body text-role-ink">
        {lines.slice(0, MAX_SHOWN).map((line) => (
          <p key={line} className="font-heading">
            {line}
          </p>
        ))}
        {overflow > 0 ? <p className="text-role-ink-muted">{t('more', { n: overflow })}</p> : null}
      </div>
      {showFix ? (
        <Button size="sm" asChild>
          <Link href={routePath('integrations', projectId)}>{t('fix')}</Link>
        </Button>
      ) : null}
    </div>
  );
}

/** Inline banner under a thread header when that chat's number is unhealthy. */
export function ThreadNumberBanner({
  number,
  projectId,
}: {
  number: InboxNumber | null;
  projectId: string;
}) {
  const t = useTranslations('inbox.banner');
  const tWa = useTranslations('integrations.whatsapp');
  if (!number || (number.health === 'connected' && !number.needsReconnect)) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-role-line border-b bg-role-page px-4 py-2">
      <p className="text-start text-label text-role-ink-muted">{t('thread')}</p>
      {number.needsReconnect ? (
        <Button size="sm" asChild>
          <Link href={routePath('integrations', projectId)}>{tWa('reconnect')}</Link>
        </Button>
      ) : null}
    </div>
  );
}
