'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import type { UserSummary } from '../../contracts/auth.ts';
import { deleteClientUser, setUserStatus } from '../../lib/actions/users.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Modal } from '../ui/modal.tsx';
import { Table, Td, Th } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';
import { ResendInvite } from './resend-invite.tsx';
import { UserStatus } from './user-status.tsx';

type Ask = { kind: 'disable' | 'delete'; user: UserSummary };

// The people of one client (Settings → Client users): a table from the md breakpoint, stacked cards on a phone. Someone
// invited gets Resend invite, everyone else Disable or Enable, and every row a bin. Disable and Delete ask first and say
// what happens; Enable and Resend act at once.
export function ClientUsersList({ projectId, users }: { projectId: string; users: UserSummary[] }) {
  const t = useTranslations('team.clientUsers');
  const tt = useTranslations('team');
  const router = useRouter();
  const { toast } = useToast();
  const showError = useErrorToast();
  const [, start] = useTransition();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (u: UserSummary, status: 'active' | 'disabled') => {
    setBusy(true);
    start(async () => {
      const res = await setUserStatus({ userId: u.id, status, projectId });
      setBusy(false);
      if (!res.ok) return showError(res.error);
      setAsk(null);
      toast(tt(status === 'disabled' ? 'toast.disabled' : 'toast.enabled', { name: u.name }));
      router.refresh();
    });
  };

  const remove = (u: UserSummary) => {
    setBusy(true);
    start(async () => {
      const res = await deleteClientUser({ projectId, userId: u.id });
      setBusy(false);
      // Already gone (deleted in another tab) is what was asked for.
      if (!res.ok && res.error.code !== 'NOT_FOUND') return showError(res.error);
      setAsk(null);
      toast(t(u.otherProjects > 0 ? 'removed' : 'deleted'));
      router.refresh();
    });
  };

  const status = (u: UserSummary) => (
    <UserStatus
      status={u.status}
      inviteExpiresAt={u.inviteExpiresAt}
      detail={t(u.status === 'disabled' ? 'cannotSignIn' : 'signsIn')}
    />
  );

  const actions = (u: UserSummary) => (
    <>
      {u.status === 'invited' ? (
        <ResendInvite user={u} />
      ) : u.status === 'disabled' ? (
        <Button
          size="sm"
          disabled={busy}
          aria-label={tt('table.enableName', { name: u.name })}
          onClick={() => change(u, 'active')}
        >
          {t('enable')}
        </Button>
      ) : (
        <Button
          size="sm"
          aria-label={tt('table.disableName', { name: u.name })}
          onClick={() => setAsk({ kind: 'disable', user: u })}
        >
          {t('disable')}
        </Button>
      )}
      <IconButton
        icon="trash"
        label={t('deleteName', { name: u.name })}
        onClick={() => setAsk({ kind: 'delete', user: u })}
      />
    </>
  );

  const deleting = ask?.kind === 'delete';
  // In another project too: only this one goes, and Disable reaches all of them (R17).
  const elsewhere = (ask?.user.otherProjects ?? 0) > 0;
  return (
    <>
      {users.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-card border border-role-line bg-role-panel md:block">
            <Table aria-label={t('list')}>
              <thead>
                <tr>
                  <Th>{tt('table.name')}</Th>
                  <Th>{tt('table.email')}</Th>
                  <Th>{tt('table.status')}</Th>
                  <Th num>{t('actions')}</Th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <Td>
                      <span className="flex items-center gap-2.5">
                        <Avatar name={u.name} tone="soft" />
                        <span className="font-heading">
                          <UserText>{u.name}</UserText>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <bdi dir="ltr">{u.email}</bdi>
                    </Td>
                    <Td>{status(u)}</Td>
                    <Td>
                      <span className="flex items-center justify-end gap-2">{actions(u)}</span>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul aria-label={t('list')} className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
            {users.map((u) => (
              <li
                key={u.id}
                className="flex min-w-0 flex-col gap-3 rounded-card border border-role-line bg-role-panel p-4"
              >
                <div className="flex items-center gap-3">
                  <Avatar name={u.name} tone="soft" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-heading">
                      <UserText>{u.name}</UserText>
                    </p>
                    <bdi dir="ltr" className="block break-all text-label text-role-ink-muted">
                      {u.email}
                    </bdi>
                  </div>
                </div>
                {status(u)}
                <div className="flex items-center justify-between gap-2">{actions(u)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Modal
        open={ask !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setAsk(null);
        }}
        title={
          deleting
            ? t(elsewhere ? 'removeTitle' : 'deleteTitle')
            : t('disableTitle', { name: ask?.user.name ?? '' })
        }
        footer={
          <>
            <Button onClick={() => setAsk(null)} disabled={busy}>
              {tt('delete.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => ask && (deleting ? remove(ask.user) : change(ask.user, 'disabled'))}
            >
              {t(deleting ? (elsewhere ? 'removeAction' : 'deleteAction') : 'disableAction')}
            </Button>
          </>
        }
      >
        {deleting ? (
          <>
            <p>
              <UserText>
                {t(elsewhere ? 'removeBody' : 'deleteBody', { name: ask?.user.name ?? '' })}
              </UserText>
            </p>
            <p className="text-role-ink-muted">{t(elsewhere ? 'removeKeeps' : 'deleteKeeps')}</p>
          </>
        ) : (
          <p>{t(elsewhere ? 'disableConfirmAll' : 'disableConfirm')}</p>
        )}
      </Modal>
    </>
  );
}
