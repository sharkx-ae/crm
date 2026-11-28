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
import { Menu, MenuItem } from '../ui/menu.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

export function Bell({ projectId }: { projectId: string | null }) {
  const t = useTranslations('shell.bell');
  const toast = useErrorToast();
  const [data, setData] = useState<NotificationsResponse | null>(null);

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

  return (
    <Menu
      label={t('label')}
      trigger={
        <button
          type="button"
          aria-label={unread > 0 ? t('unread', { n: unread }) : t('label')}
          className="focus-ring relative flex h-10 cursor-pointer items-center gap-1.5 rounded-field ps-2.5 pe-2.5 font-label text-sx-black hover:bg-sx-shell"
        >
          <Icon name="bell" />
          {unread > 0 ? <span className="tabular-nums">{unread}</span> : null}
        </button>
      }
    >
      {data && data.items.length > 0 ? (
        data.items.map((item) => (
          <MenuItem key={item.id} disabled>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={item.read ? 'text-sx-muted' : 'font-heading'}>{item.title}</span>
              <span className="text-label text-sx-muted">{item.projectName}</span>
            </span>
          </MenuItem>
        ))
      ) : (
        <MenuItem disabled>{t('empty')}</MenuItem>
      )}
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
