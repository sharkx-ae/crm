// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import { updateProjectBusinessType } from '../../lib/actions/projects.ts';
import { renderIntl } from '../../test/render.tsx';
import { chooseOption } from '../../test/select.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { BusinessTypeForm } from './business-type-form.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../lib/actions/projects.ts', () => ({ updateProjectBusinessType: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';

it('explains the chosen type, saves it, and has nothing to save until it changes', async () => {
  vi.mocked(updateProjectBusinessType).mockResolvedValue({ ok: true, data: {} as never });
  renderIntl(
    <ToastProvider>
      <BusinessTypeForm projectId={P} businessType="b2c" />
    </ToastProvider>,
    { extra: { projects } },
  );
  const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(screen.getByText('Each person is their own contact.')).toBeTruthy();
  await chooseOption(screen.getByLabelText('Type'), 'B2B, sells to companies');
  expect(screen.getByText(/share a company email domain/)).toBeTruthy();
  await userEvent.click(save);
  expect(updateProjectBusinessType).toHaveBeenCalledWith({ projectId: P, businessType: 'b2b' });
  expect(await screen.findByText('Client type saved')).toBeTruthy();
});
