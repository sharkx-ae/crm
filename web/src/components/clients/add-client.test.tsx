// @vitest-environment jsdom

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { AddClient } from './add-client.tsx';

const P = '11111111-1111-4111-8111-111111111111';
const push = vi.fn();
type Created = { projectId: string; firstUserStatus?: 'invited' | 'active' };
const create = vi.fn(async (_input: Record<string, unknown>) => ({
  ok: true as const,
  data: { projectId: P } as Created,
}));
vi.mock('../../lib/actions/projects.ts', () => ({
  createProject: (input: Record<string, unknown>) => create(input),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

const view = () =>
  renderIntl(
    <ToastProvider>
      <AddClient defaultOpen />
    </ToastProvider>,
    { extra: { projects } },
  );

const fillRequired = () => {
  fireEvent.change(screen.getByLabelText(projects.create.name), {
    target: { value: 'Quiet Clinic' },
  });
  fireEvent.change(screen.getByLabelText(projects.create.industry), {
    target: { value: 'Clinic' },
  });
};

describe('AddClient', () => {
  it('is enabled without an email, disabled with abc, and omits firstUser when the field is empty', async () => {
    create.mockClear();
    push.mockClear();
    view();
    const submit = screen.getByRole('button', { name: projects.create.submit });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fillRequired();
    expect((submit as HTMLButtonElement).disabled).toBe(false);

    const email = screen.getByLabelText(projects.create.email);
    fireEvent.change(email, { target: { value: 'abc' } });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain(projects.create.emailInvalid);

    fireEvent.change(email, { target: { value: '   ' } });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(submit);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({
      name: 'Quiet Clinic',
      city: 'Dubai',
      industry: 'Clinic',
      businessType: 'b2c',
    });
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty('firstUser');
    expect(await screen.findByText('Quiet Clinic created')).toBeTruthy();
    expect(push).toHaveBeenCalledWith(`/p/${P}/overview`);
  });

  it('sends firstUser and the invite toast when an email is given', async () => {
    create.mockClear();
    view();
    fillRequired();
    fireEvent.change(screen.getByLabelText(projects.create.email), {
      target: { value: 'owner@quiet.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: projects.create.submit }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({
      name: 'Quiet Clinic',
      city: 'Dubai',
      industry: 'Clinic',
      businessType: 'b2c',
      firstUser: { email: 'owner@quiet.test' },
    });
    expect(
      await screen.findByText('Quiet Clinic created. Invite sent to owner@quiet.test.'),
    ).toBeTruthy();
  });

  it('says someone who already has an account now has access, not that an invite was sent (R17)', async () => {
    create.mockResolvedValueOnce({
      ok: true,
      data: { projectId: P, firstUserStatus: 'active' },
    });
    view();
    fillRequired();
    fireEvent.change(screen.getByLabelText(projects.create.email), {
      target: { value: 'owner@quiet.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: projects.create.submit }));
    expect(
      await screen.findByText('Quiet Clinic created. owner@quiet.test now has access.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Invite sent/)).toBeNull();
  });
});
