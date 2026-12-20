'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { UserSummary } from '../../contracts/auth.ts';
import { setUserStatus } from '../../lib/actions/users.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Chip, type ChipTone } from '../ui/chip.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem } from '../ui/menu.tsx';
import { Modal } from '../ui/modal.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const TONE: Record<UserSummary['status'], ChipTone> = {
  active: 'ok',
  invited: 'warn',
  disabled: 'off',
};

// The people of one client (Settings → Client users): a table from the md breakpoint, stacked cards on a phone. Disable
// asks first and says what happens; Enable acts at once. Resend and cancel invite are not offered: the api has no such action.
export function ClientUsersList({ users }: { users: UserSummary[] }) {
  const t = useTranslations('team.clientUsers');
  const tt = useTranslations('team');
  const f = useFormatter();
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [, start] = useTransition();
  const [target, setTarget] = useState<UserSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (u: UserSummary, status: 'active' | 'disabled') => {
    setBusy(true);
    start(async () => {
      const res = await setUserStatus({ userId: u.id, status });
      setBusy(false);
      if (!res.ok) return showError(res.error);
      setTarget(null);
      toast(tt(status === 'disabled' ? 'toast.disabled' : 'toast.enabled', { name: u.name }));
      router.refresh();
    });
  };

  if (users.length === 0) return <EmptyState title={t('empty')} />;

  const chips = (u: UserSummary) => (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Chip tone="tag">{t('role.member')}</Chip>
      <Chip tone={TONE[u.status]}>{t(`status.${u.status}`)}</Chip>
      {u.status === 'invited' ? (
        <span className="text-label text-role-ink-muted">
          {t('invitedOn', { date: f.dateTime(new Date(u.createdAt), { dateStyle: 'medium' }) })}
        </span>
      ) : null}
    </span>
  );

  const actions = (u: UserSummary) => (
    <Menu
      label={t('menuLabel')}
      trigger={<IconButton label={t('menu', { name: u.name })} icon="more" />}
    >
      {u.status === 'disabled' ? (
        <MenuItem onSelect={() => change(u, 'active')}>
          <Icon name="check" size="sm" />
          {t('enable')}
        </MenuItem>
      ) : (
        <MenuItem onSelect={() => setTarget(u)} className="text-role-danger">
          <Icon name="lock" size="sm" />
          {t('disable')}
        </MenuItem>
      )}
    </Menu>
  );

  return (
    <>
      <div className="hidden overflow-hidden rounded-card border border-role-line bg-role-panel md:block">
        <Table aria-label={t('list')}>
          <thead>
            <tr>
              <Th>{tt('table.name')}</Th>
              <Th>{tt('table.email')}</Th>
              <Th>{tt('table.status')}</Th>
              <Th>
                <span className="sr-only">{t('menuLabel')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <Td>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={u.name} size="sm" tone="soft" />
                    <span className="font-heading">
                      <UserText>{u.name}</UserText>
                    </span>
                  </span>
                </Td>
                <Td>
                  <bdi dir="ltr">{u.email}</bdi>
                </Td>
                <Td>{chips(u)}</Td>
                <Td>{actions(u)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <ul aria-label={t('list')} className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
        {users.map((u) => (
          <li
            key={u.id}
            className="flex min-w-0 flex-col gap-2 rounded-card border border-role-line bg-role-panel p-4"
          >
            <div className="flex items-center gap-3">
              <Avatar name={u.name} size="sm" tone="soft" />
              <span className="min-w-0 flex-1 truncate font-heading">
                <UserText>{u.name}</UserText>
              </span>
              {actions(u)}
            </div>
            {chips(u)}
            <bdi dir="ltr" className="break-all text-label text-role-ink-muted">
              {u.email}
            </bdi>
          </li>
        ))}
      </ul>
      <Modal
        open={target !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setTarget(null);
        }}
        title={t('disableTitle', { name: target?.name ?? '' })}
        footer={
          <>
            <Button onClick={() => setTarget(null)} disabled={busy}>
              {tt('delete.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => target && change(target, 'disabled')}
            >
              {t('disableAction')}
            </Button>
          </>
        }
      >
        <p>{t('disableConfirm')}</p>
      </Modal>
    </>
  );
}
