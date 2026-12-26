// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import team from '../../../messages/en/team.json';
import type { UserSummary } from '../../contracts/auth.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ClientUsersList } from './client-users-list.tsx';
import { UsersTable } from './users-table.tsx';

type Result = { ok: true; data: unknown } | { ok: false; error: { code: string } };
const done: Result = { ok: true, data: {} };
const setStatus = vi.fn(async (_: unknown): Promise<Result> => done);
const resend = vi.fn(async (_: unknown): Promise<Result> => done);
const remove = vi.fn(async (_: unknown): Promise<Result> => done);
const refresh = vi.fn();
vi.mock('../../lib/actions/users.ts', () => ({
  setUserStatus: (i: unknown) => setStatus(i),
  resendInvite: (i: unknown) => resend(i),
  deleteClientUser: (i: unknown) => remove(i),
  deleteManager: vi.fn(),
}));
vi.mock('../../lib/actions/tour.ts', () => ({ resetUserTour: vi.fn() }));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh }) }));
beforeEach(() => vi.clearAllMocks());

const P = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const user = (
  n: number,
  name: string,
  status: UserSummary['status'],
  inviteExpiresAt: string | null = null,
): UserSummary => ({
  id: id(n),
  name,
  email: `${name.toLowerCase()}@client.ae`,
  role: 'client',
  status,
  projectId: P,
  createdAt: '2026-12-01T10:00:00.000Z',
  inviteExpiresAt,
  otherProjects: 0,
});
const users = [
  user(1, 'Amal', 'active'),
  user(2, 'Bashir', 'invited', inHours(14)),
  user(3, 'Chen', 'disabled'),
  user(4, 'Dana', 'invited', inHours(-49)),
];

const view = (list = users) => {
  renderIntl(
    <ToastProvider>
      <ClientUsersList projectId={P} users={list} />
    </ToastProvider>,
    { extra: { team, errors } },
  );
  // The phone cards carry the same people; the table is enough for the actions.
  const table = screen.getByRole('table', { name: 'Client users' });
  return within(table);
};

describe('ClientUsersList', () => {
  it('says each status in words, with how long an invite link still works', () => {
    const table = view();
    expect(table.getAllByRole('row')).toHaveLength(5);
    const phone = within(screen.getByRole('list', { name: 'Client users' }));
    expect(phone.getAllByRole('listitem')).toHaveLength(4);
    for (const list of [table, phone]) {
      expect(list.getByText('Active')).toBeTruthy();
      expect(list.getByText('Signs in with password and code')).toBeTruthy();
      expect(list.getByText('Invited')).toBeTruthy();
      expect(list.getByText('Link expires in 14 hours')).toBeTruthy();
      expect(list.getByText('Invite expired')).toBeTruthy();
      expect(list.getByText('Link expired 2 days ago')).toBeTruthy();
      expect(list.getByText('Disabled')).toBeTruthy();
      expect(list.getByText('Cannot sign in')).toBeTruthy();
    }
  });

  it('offers Resend invite to invited people only, and says where the new link went', async () => {
    const table = view();
    expect(table.getAllByRole('button', { name: /^Resend invite to/ })).toHaveLength(2);
    expect(table.queryByRole('button', { name: 'Disable Bashir' })).toBeNull();
    fireEvent.click(table.getByRole('button', { name: 'Resend invite to Dana' }));
    expect(await screen.findByText('New invite sent to dana@client.ae')).toBeTruthy();
    expect(resend).toHaveBeenCalledWith({ userId: id(4) });
    expect(refresh).toHaveBeenCalled();
  });

  it('shows the error and refreshes when the invite was accepted meanwhile', async () => {
    resend.mockResolvedValueOnce({ ok: false, error: { code: 'CONFLICT' } });
    const table = view();
    fireEvent.click(table.getByRole('button', { name: 'Resend invite to Bashir' }));
    expect(await screen.findByText('They already joined or were disabled')).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByText(/New invite sent/)).toBeNull();
  });

  it('asks before deleting, says what goes and what stays, and then deletes that person', async () => {
    const table = view();
    fireEvent.click(table.getByRole('button', { name: 'Delete Amal' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete this user?' }));
    expect(dialog.getByText(/Amal is signed out and loses access at once/)).toBeTruthy();
    expect(dialog.getByText(/its leads and its chats stay/)).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete user' }));
    expect(await screen.findByText('User deleted')).toBeTruthy();
    expect(remove).toHaveBeenCalledWith({ projectId: P, userId: id(1) });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('someone in another project is removed from this one only, and Disable says it reaches all (R17)', async () => {
    const table = view([{ ...user(1, 'Amal', 'active'), otherProjects: 1 }]);
    fireEvent.click(table.getByRole('button', { name: 'Disable Amal' }));
    expect(await screen.findByText(/not be able to sign in to any of their projects/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(table.getByRole('button', { name: 'Delete Amal' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove from this project?' }));
    expect(dialog.getByText(/They keep their other projects/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Remove user' }));
    expect(await screen.findByText('User removed from this project')).toBeTruthy();
    expect(remove).toHaveBeenCalledWith({ projectId: P, userId: id(1) });
  });

  it('Cancel deletes nobody; a refusal keeps the dialog open', async () => {
    remove.mockResolvedValueOnce({ ok: false, error: { code: 'FORBIDDEN' } });
    const table = view();
    const u = userEvent.setup();
    await u.click(table.getByRole('button', { name: 'Delete Chen' }));
    await u.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(remove).not.toHaveBeenCalled();
    await u.click(table.getByRole('button', { name: 'Delete Chen' }));
    await u.click(screen.getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText('User deleted')).toBeNull();
  });

  it('asks before disabling, says what happens, and then disables', async () => {
    const table = view();
    fireEvent.click(table.getByRole('button', { name: 'Disable Amal' }));
    expect(
      await screen.findByText('They will not be able to sign in. Their history stays.'),
    ).toBeTruthy();
    expect(setStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    await waitFor(() =>
      expect(setStatus).toHaveBeenCalledWith({ userId: id(1), status: 'disabled', projectId: P }),
    );
  });

  it('enables a disabled person at once, without a dialog', async () => {
    const table = view();
    fireEvent.click(table.getByRole('button', { name: 'Enable Chen' }));
    await waitFor(() =>
      expect(setStatus).toHaveBeenCalledWith({ userId: id(3), status: 'active', projectId: P }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('UsersTable (managers)', () => {
  it('shows the time left and Resend invite on invited managers only', async () => {
    const managers = users.map((u) => ({ ...u, role: 'manager' as const, projectId: null }));
    renderIntl(
      <ToastProvider>
        <UsersTable users={managers} emptyText="None" allowDelete />
      </ToastProvider>,
      { extra: { team, errors } },
    );
    expect(screen.getByText('Link expires in 14 hours')).toBeTruthy();
    expect(screen.getByText('Invite expired')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Resend invite to/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Resend invite to Bashir' }));
    expect(await screen.findByText('New invite sent to bashir@client.ae')).toBeTruthy();
    expect(resend).toHaveBeenCalledWith({ userId: id(2) });
  });
});
