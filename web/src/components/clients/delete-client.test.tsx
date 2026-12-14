// @vitest-environment jsdom

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { DeleteClient } from './delete-client.tsx';

type Result = { ok: true; data: { ok: true } } | { ok: false; error: { code: string } };
let release: (r: Result) => void = () => {};
const remove = vi.fn(
  (_input: { projectId: string }) =>
    new Promise<Result>((resolve) => {
      release = resolve;
    }),
);
vi.mock('../../lib/actions/projects.ts', () => ({
  deleteProject: (input: { projectId: string }) => remove(input),
}));
const refresh = vi.fn();
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  usePathname: () => '/clients',
}));

const P = '11111111-1111-4111-8111-111111111111';
const view = () =>
  renderIntl(
    <ToastProvider>
      <input type="search" aria-label="search" />
      <DeleteClient projectId={P} name="Lumière Aesthetics" />
    </ToastProvider>,
    { extra: { projects } },
  );

describe('DeleteClient', () => {
  it('opens a dialog, cancel deletes nothing, then confirm sends exactly one request', async () => {
    remove.mockClear();
    view();
    const button = screen.getByRole('button', { name: 'Delete Lumière Aesthetics' });
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Delete Lumière Aesthetics?' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(remove).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(button));

    fireEvent.click(button);
    const confirm = screen.getByRole('button', { name: 'Delete project' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith({ projectId: P });
    // While it runs, Cancel is disabled and the dialog stays.
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();

    await act(async () => release({ ok: true, data: { ok: true } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Lumière Aesthetics deleted')).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps the dialog open and shows an error when the api refuses', async () => {
    remove.mockClear();
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Lumière Aesthetics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    await act(async () => release({ ok: false, error: { code: 'CONFLICT' } }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
