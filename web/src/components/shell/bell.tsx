'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import {
  type NotificationsResponse,
  notificationsResponse,
} from '../../contracts/notifications.ts';
import { markNotificationsRead } from '../../lib/actions/notifications.ts';
import { useAutoRefresh } from '../../lib/use-auto-refresh.ts';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuSeparator } from '../ui/menu.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

// The list opens with a short page and grows by a bigger step each time, so a long list never starts as a wall.
const FIRST = 7;
const STEP = 10;
const BADGE_MAX = 99;

export function Bell({ projectId }: { projectId: string | null }) {
  const t = useTranslations('shell.bell');
  const toast = useErrorToast();
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [shown, setShown] = useState(FIRST);

  const load = useCallback(() => {
    const query = projectId ? `?projectId=${projectId}` : '';
    void fetch(`/api/notifications${query}`, { headers: { accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) return;
        const parsed = notificationsResponse.safeParse(await res.json());
        if (parsed.success) setData(parsed.data);
      })
      .catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);
  useAutoRefresh({ intervalMs: 30_000, paused: false, onRefresh: load });

  const unread = data?.unread ?? 0;

  const items = data?.items ?? [];
  const remaining = Math.max(0, items.length - shown);

  return (
    <Menu
      label={t('label')}
      onOpenChange={(open) => !open && setShown(FIRST)}
      trigger={
        <button
          type="button"
          aria-label={unread > 0 ? t('unread', { n: unread }) : t('label')}
          className="focus-ring relative grid size-10 cursor-pointer place-items-center rounded-field text-role-ink hover:bg-role-hover"
        >
          <Icon name="bell" size="lg" />
          {unread > 0 ? (
            <span
              aria-hidden="true"
              className="absolute top-0.5 end-0 grid h-4 min-w-4 place-items-center rounded-full bg-role-accent px-1 font-label text-[10px] leading-none text-role-on-accent tabular-nums ring-2 ring-role-panel"
            >
              {unread > BADGE_MAX ? `${BADGE_MAX}+` : unread}
            </span>
          ) : null}
        </button>
      }
    >
      {items.length > 0 ? (
        items.slice(0, shown).map((item) => (
          // A plain row, not a disabled menu item: disabled items are drawn faded, and these should read clearly.
          <div
            key={item.id}
            className="flex items-start gap-2.5 rounded-lg px-2.5 py-[9px] text-start font-label"
          >
            <span
              aria-hidden="true"
              className={`mt-[7px] size-2 flex-none rounded-full ${item.read ? 'bg-transparent' : 'bg-role-accent'}`}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={item.read ? 'text-role-ink-muted' : 'font-heading text-role-ink'}>
                {item.title}
              </span>
              <span className="text-label text-role-ink-muted">{item.projectName}</span>
            </span>
          </div>
        ))
      ) : (
        <div className="px-2.5 py-[9px] font-label text-role-ink-muted">{t('empty')}</div>
      )}
      {remaining > 0 ? (
        <MenuItem
          // Keep the menu open: this only shows more rows.
          onSelect={(e) => {
            e.preventDefault();
            setShown((n) => n + STEP);
          }}
          className="justify-center font-heading text-role-accent"
        >
          {t('more', { n: Math.min(STEP, remaining) })}
        </MenuItem>
      ) : null}
      <MenuSeparator />
      <MenuItem
        onSelect={() => {
          void markNotificationsRead({ projectId: projectId ?? undefined }).then((res) => {
            if (!res.ok) toast(res.error);
            else load();
          });
        }}
      >
        {t('markRead')}
      </MenuItem>
    </Menu>
  );
}
