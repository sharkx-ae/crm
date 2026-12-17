'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import type { UserSummary } from '../../contracts/auth.ts';
import { resetUserTour } from '../../lib/actions/tour.ts';
import { deleteManager, setUserStatus } from '../../lib/actions/users.ts';
import { useRouter } from '../../lib/i18n/navigation.ts';
import { useLocalTable } from '../../lib/use-local-table.ts';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { EmptyState } from '../ui/empty-state.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuSeparator } from '../ui/menu.tsx';
import { Modal } from '../ui/modal.tsx';
import { Pagination } from '../ui/pagination.tsx';
import { Switch } from '../ui/switch.tsx';
import { SortTh, Table, Td } from '../ui/table.tsx';
import { useToast } from '../ui/toast.tsx';
import { useErrorToast } from '../ui/use-error-toast.ts';

const DOT: Record<UserSummary['status'], string> = {
  active: 'bg-yan-blue',
  invited: 'bg-yan-rose',
  disabled: 'bg-role-ink-faint',
};

// Fixed column widths: a status word of a different length never moves the other columns.
const WIDTH = { name: 'w-[34%]', email: 'w-[40%]', status: 'w-[26%]' } as const;

type SortKey = 'name' | 'email' | 'status';
const sortValue = (u: UserSummary, key: SortKey) => u[key];

// Managers (Team, F2b S3) and client users (F10a S2): name, email, status, Disable/Enable. Disabling signs the person
// out at once (the api revokes their sessions) and takes a manager out of round-robin.
export function UsersTable({
  users,
  emptyText,
  tone = 'ink',
  resetTour = false,
  allowDelete = false,
}: {
  users: UserSummary[];
  emptyText: string;
  tone?: 'ink' | 'soft';
  /** Super admin only: clear this person's tour so it offers itself again. */
  resetTour?: boolean;
  /** Super admin, managers only: offer Delete (with a confirmation). */
  allowDelete?: boolean;
}) {
  const t = useTranslations('team');
  const tUi = useTranslations('ui');
  const router = useRouter();
  const { toast } = useToast();
  // The toggle answers at once: `pending` holds the state the person asked for until the refreshed list arrives (or the
  // call fails, which puts the toggle back).
  // It belongs to the list it was asked on: a new list (after the refresh) leaves it behind.
  const [asked, setAsked] = useState<{
    list: UserSummary[];
    want: Record<string, 'active' | 'disabled'>;
  }>({ list: users, want: {} });
  const pending = asked.list === users ? asked.want : {};
  const showError = useErrorToast();
  const [, start] = useTransition();
  const resetting = useRef(false);
  const reset = (u: UserSummary) => {
    if (resetting.current) return;
    resetting.current = true;
    start(async () => {
      try {
        const res = await resetUserTour({ userId: u.id, tourId: 'welcome' });
        if (!res.ok) return showError(res.error);
        toast(t('toast.tourReset', { name: u.name }));
      } finally {
        resetting.current = false;
      }
    });
  };
  const table = useLocalTable(users, sortValue);

  const [doomed, setDoomed] = useState<UserSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const confirmDelete = async () => {
    if (!doomed) return;
    setDeleting(true);
    try {
      const res = await deleteManager({ userId: doomed.id });
      if (!res.ok && res.error.code !== 'NOT_FOUND') return showError(res.error);
      toast(t('toast.deleted', { name: doomed.name }));
      setDoomed(null);
      router.refresh();
    } finally {
      setDeleting(false);
    }
  };

  const toggle = (u: UserSummary) => {
    if (pending[u.id]) return;
    const status = u.status === 'disabled' ? 'active' : 'disabled';
    setAsked({ list: users, want: { ...pending, [u.id]: status } });
    start(async () => {
      const res = await setUserStatus({ userId: u.id, status });
      if (!res.ok) {
        setAsked((a) => ({
          ...a,
          want: Object.fromEntries(Object.entries(a.want).filter(([id]) => id !== u.id)),
        }));
        showError(res.error);
        return;
      }
      toast(t(status === 'disabled' ? 'toast.disabled' : 'toast.enabled', { name: u.name }));
      router.refresh();
    });
  };

  if (users.length === 0) return <EmptyState title={emptyText} />;

  return (
    <>
      <Table aria-label={t('table.label')} className="min-w-[40rem] table-fixed">
        <thead>
          <tr>
            {(['name', 'email', 'status'] as const).map((key) => (
              <SortTh
                key={key}
                className={WIDTH[key]}
                sortKey={key}
                active={table.sort.sort}
                dir={table.sort.dir}
                onSort={table.onSort}
                label={tUi('sortBy', { column: t(`table.${key}`) })}
              >
                {t(`table.${key}`)}
              </SortTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.view.map((u) => {
            const want = pending[u.id];
            const on = want ? want === 'active' : u.status !== 'disabled';
            // Turning off shows Disabled straight away; turning on keeps the server's word (Active or Invited) until it answers.
            const shown = want === 'disabled' ? 'disabled' : u.status;
            return (
              <tr key={u.id}>
                <Td>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={u.name} size="sm" tone={tone} />
                    <span className="font-heading">
                      <UserText>{u.name}</UserText>
                    </span>
                  </span>
                </Td>
                <Td>
                  <bdi dir="ltr">{u.email}</bdi>
                </Td>
                <Td>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Switch
                      size="sm"
                      checked={on}
                      label={t(on ? 'table.disableName' : 'table.enableName', { name: u.name })}
                      onCheckedChange={() => toggle(u)}
                    />
                    <span className="inline-flex items-center gap-2">
                      <i aria-hidden="true" className={`block size-2 rounded-full ${DOT[shown]}`} />
                      {t(`status.${shown}`)}
                    </span>
                    {resetTour || allowDelete ? (
                      <Menu
                        trigger={
                          <IconButton label={t('table.editName', { name: u.name })} icon="edit" />
                        }
                        label={t('table.menu')}
                      >
                        {resetTour ? (
                          <MenuItem onSelect={() => reset(u)}>
                            <Icon name="refresh" size="sm" />
                            {t('table.resetTour')}
                          </MenuItem>
                        ) : null}
                        {resetTour && allowDelete ? <MenuSeparator /> : null}
                        {allowDelete ? (
                          <MenuItem onSelect={() => setDoomed(u)} className="text-role-danger">
                            <Icon name="trash" size="sm" />
                            {t('table.delete')}
                          </MenuItem>
                        ) : null}
                      </Menu>
                    ) : null}
                  </span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Pagination
        page={table.page}
        size={table.size}
        total={table.total}
        shown={table.view.length}
        onPageChange={table.onPageChange}
        onSizeChange={table.onSizeChange}
      />
      <Modal
        open={doomed !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDoomed(null);
        }}
        title={t('delete.title')}
        footer={
          <>
            <Button onClick={() => setDoomed(null)} disabled={deleting}>
              {t('delete.cancel')}
            </Button>
            <Button variant="danger" loading={deleting} onClick={() => void confirmDelete()}>
              {deleting ? t('delete.deleting') : t('delete.confirm')}
            </Button>
          </>
        }
      >
        <p>
          <UserText>{t('delete.body', { name: doomed?.name ?? '' })}</UserText>
        </p>
      </Modal>
    </>
  );
}
