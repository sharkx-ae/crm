// @vitest-environment jsdom

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { EditClient } from './edit-client.tsx';

type Result = { ok: true; data: { name: string } } | { ok: false; error: { code: string } };
const save = vi.fn(
  async (_i: Record<string, string>): Promise<Result> => ({
    ok: true,
    data: { name: 'Pearl Clinic' },
  }),
);
vi.mock('../../lib/actions/projects.ts', () => ({
  updateProjectDetails: (i: Record<string, string>) => save(i),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const P = '11111111-1111-4111-8111-111111111111';
const view = () =>
  renderIntl(
    <ToastProvider>
      <EditClient projectId={P} name="Pearl Derma" city="Abu Dhabi" industry="Dermatology" />
    </ToastProvider>,
    { extra: { projects } },
  );

describe('EditClient', () => {
  it('opens prefilled, saves the three fields in one call, and closes', async () => {
    save.mockClear();
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Pearl Derma' }));
    expect((screen.getByLabelText('Client project name') as HTMLInputElement).value).toBe(
      'Pearl Derma',
    );
    fireEvent.change(screen.getByLabelText('Client project name'), {
      target: { value: 'Pearl Clinic' },
    });
    fireEvent.change(screen.getByLabelText('Industry'), { target: { value: 'Skin clinic' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      projectId: P,
      name: 'Pearl Clinic',
      city: 'Abu Dhabi',
      industry: 'Skin clinic',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Pearl Clinic updated')).toBeTruthy();
  });

  it('cancel sends nothing, and a taken name shows an inline error and stays open', async () => {
    save.mockClear();
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Pearl Derma' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save).not.toHaveBeenCalled();

    save.mockResolvedValueOnce({ ok: false, error: { code: 'CONFLICT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Pearl Derma' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' })));
    expect(await screen.findByText('Another client project already has this name.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('will not save with an empty name', () => {
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Pearl Derma' }));
    fireEvent.change(screen.getByLabelText('Client project name'), { target: { value: ' ' } });
    expect(
      (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
