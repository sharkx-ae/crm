// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import team from '../../../messages/en/team.json';
import type { UserSummary } from '../../contracts/auth.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ClientUsersList } from './client-users-list.tsx';

const setStatus = vi.fn(async (_: { userId: string; status: string }) => ({
  ok: true as const,
  data: {},
}));
vi.mock('../../lib/actions/users.ts', () => ({
  setUserStatus: (i: { userId: string; status: string }) => setStatus(i),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const user = (id: string, name: string, status: UserSummary['status']): UserSummary => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  name,
  email: `${name.toLowerCase()}@client.ae`,
  role: 'client',
  status,
  projectId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-12-01T10:00:00.000Z',
});
const users = [
  user('1', 'Amal', 'active'),
  user('2', 'Bashir', 'invited'),
  user('3', 'Chen', 'disabled'),
];

const view = () =>
  renderIntl(
    <ToastProvider>
      <ClientUsersList users={users} />
    </ToastProvider>,
    { extra: { team } },
  );

describe('ClientUsersList', () => {
  it('shows a status chip as text for each person, and a date next to Invited', () => {
    view();
    const phone = screen.getByRole('list', { name: 'Client users' });
    expect(within(phone).getAllByRole('listitem')).toHaveLength(3);
    expect(within(phone).getByText('Active')).toBeTruthy();
    expect(within(phone).getByText('Disabled')).toBeTruthy();
    expect(within(phone).getByText('Invited')).toBeTruthy();
    expect(within(phone).getByText(/^Invited \w+ \d+, 2026$/)).toBeTruthy();
    // The desktop table carries the same people.
    expect(
      within(screen.getByRole('table', { name: 'Client users' })).getAllByRole('row'),
    ).toHaveLength(4);
  });

  it('asks before disabling, says what happens, and then disables', async () => {
    view();
    const u = userEvent.setup();
    await u.click(screen.getAllByRole('button', { name: 'Actions for Amal' })[0] as HTMLElement);
    await u.click(await screen.findByRole('menuitem', { name: 'Disable' }));
    expect(
      await screen.findByText('They will not be able to sign in. Their history stays.'),
    ).toBeTruthy();
    expect(setStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    await waitFor(() =>
      expect(setStatus).toHaveBeenCalledWith({
        userId: '00000000-0000-4000-8000-000000000001',
        status: 'disabled',
      }),
    );
  });

  it('enables a disabled person at once, without a dialog', async () => {
    view();
    const u = userEvent.setup();
    await u.click(screen.getAllByRole('button', { name: 'Actions for Chen' })[0] as HTMLElement);
    await u.click(await screen.findByRole('menuitem', { name: 'Enable' }));
    await waitFor(() =>
      expect(setStatus).toHaveBeenCalledWith({
        userId: '00000000-0000-4000-8000-000000000003',
        status: 'active',
      }),
    );
  });
});
