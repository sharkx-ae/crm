// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import type { BusinessHoursDay } from '../../contracts/projects.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { HoursForm } from './hours-form.tsx';

const update = vi.fn(async () => ({ ok: true as const, data: {} }));
vi.mock('../../lib/actions/projects.ts', () => ({ updateProjectSettings: () => update() }));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const P = '11111111-1111-4111-8111-111111111111';
const week = (): BusinessHoursDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: day <= 5, from: '09:00', to: '17:00' }));

const view = () =>
  renderIntl(
    <ToastProvider>
      <HoursForm projectId={P} timezone="Asia/Dubai" businessHours={week()} />
    </ToastProvider>,
    { extra: { projects } },
  );

describe('HoursForm', () => {
  it('shows an inline error and blocks Save when closing is not after opening', () => {
    view();
    fireEvent.change(screen.getByLabelText('Mon closes'), { target: { value: '08:00' } });
    expect(screen.getByText('Closing time must be after opening time.')).toBeTruthy();
    expect(screen.getByLabelText('Mon closes').getAttribute('aria-invalid')).toBe('true');
    expect(
      (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('copies Monday to the other weekdays, and Discard undoes it', () => {
    view();
    fireEvent.change(screen.getByLabelText('Mon closes'), { target: { value: '12:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy to all weekdays' }));
    expect((screen.getByLabelText('Fri closes') as HTMLInputElement).value).toBe('12:00');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect((screen.getByLabelText('Fri closes') as HTMLInputElement).value).toBe('17:00');
    expect(screen.queryByText('You have unsaved changes')).toBeNull();
  });

  it('saves and clears the bar', async () => {
    view();
    fireEvent.change(screen.getByLabelText('Tue closes'), { target: { value: '18:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('You have unsaved changes')).toBeNull());
  });
});
