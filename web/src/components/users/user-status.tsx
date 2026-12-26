'use client';

import { useNow, useTranslations } from 'next-intl';
import type { UserSummary } from '../../contracts/auth.ts';
import { cx } from '../../lib/cx.ts';
import { inviteExpiry } from '../../lib/users/invite-expiry.ts';

const DOT: Record<UserSummary['status'], string> = {
  active: 'bg-yan-blue',
  invited: 'bg-yan-rose',
  disabled: 'bg-role-ink-faint',
};

/**
 * A person's state as a dot and words, never colour alone. Someone invited also reads how long the link still works, or
 * that it has expired. `detail` is the second line for the other two states.
 */
export function UserStatus({
  status,
  inviteExpiresAt,
  detail,
}: {
  status: UserSummary['status'];
  inviteExpiresAt: string | null;
  detail?: string;
}) {
  const t = useTranslations('team');
  const now = useNow({ updateInterval: 60_000 });
  const invite = status === 'invited' ? inviteExpiry(inviteExpiresAt, now) : null;
  const line = invite ? t(`invite.${invite.key}`, { n: invite.n }) : detail;
  return (
    // The server and the browser can round to different hours. React then keeps the server's text until the hour changes.
    <span className="flex min-w-0 flex-col gap-0.5" suppressHydrationWarning>
      <span className="inline-flex items-center gap-2 font-heading text-role-ink">
        <i
          aria-hidden="true"
          className={cx(
            'block size-2 flex-none rounded-full',
            invite?.expired ? 'bg-role-danger' : DOT[status],
          )}
        />
        <span suppressHydrationWarning>
          {invite?.expired ? t('invite.expired') : t(`status.${status}`)}
        </span>
      </span>
      {line ? (
        <span className="ps-4 text-label text-role-ink-muted" suppressHydrationWarning>
          {line}
        </span>
      ) : null}
    </span>
  );
}
