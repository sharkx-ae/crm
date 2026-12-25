import { useTranslations } from 'next-intl';
import type { InboxNumber } from '../../contracts/inbox.ts';
import { numberName } from './number-menu.tsx';

const MAX_SHOWN = 2;

/**
 * Slim progress strip above the chat list while a number imports its history: the number, a 0 to 100 bar and the
 * percentage. Once the import is done the number is no longer `syncing`, so the strip simply disappears.
 */
export function SyncBar({ numbers }: { numbers: readonly InboxNumber[] }) {
  const t = useTranslations('inbox.sync');
  // At 100% the import is done even if the state has not flipped yet: the strip goes away.
  const syncing = numbers.filter((n) => n.syncState === 'syncing' && n.syncPct < 100);
  if (syncing.length === 0) return null;
  return (
    <div className="mx-4 mb-3 flex flex-none flex-col gap-2 rounded-field bg-role-accent-soft px-4 py-3">
      {syncing.slice(0, MAX_SHOWN).map((n) => {
        const pct = Math.max(0, Math.min(100, Math.round(n.syncPct)));
        const name = numberName(n);
        return (
          <div key={n.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-label">
              <span className="min-w-0 truncate font-heading text-role-ink">
                {t('title', { number: name })}
              </span>
              <span className="flex-none text-role-ink-muted tabular-nums">{pct}%</span>
            </div>
            <div
              role="progressbar"
              aria-label={t('title', { number: name })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="h-1.5 w-full overflow-hidden rounded-full bg-role-line"
            >
              <div
                className="h-full rounded-full bg-role-accent transition-[width] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
      {syncing.length > MAX_SHOWN ? (
        <p className="text-label text-role-ink-muted">
          {t('more', { n: syncing.length - MAX_SHOWN })}
        </p>
      ) : null}
    </div>
  );
}
