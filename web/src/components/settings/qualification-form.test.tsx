// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import projects from '../../../messages/en/projects.json';
import qualification from '../../../messages/en/qualification.json';
import type { QualificationSettings } from '../../contracts/qualification.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { QualificationForm } from './qualification-form.tsx';

const save = vi.fn(
  async (
    input: QualificationSettings & { projectId: string },
  ): Promise<
    { ok: true; data: QualificationSettings } | { ok: false; error: { code: string } }
  > => ({
    ok: true,
    data: {
      mqlDefinition: input.mqlDefinition,
      sqlDefinition: input.sqlDefinition,
      reasons: input.reasons,
    },
  }),
);
vi.mock('../../lib/actions/qualification.ts', () => ({
  saveQualification: (input: QualificationSettings & { projectId: string }) => save(input),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const P = '11111111-1111-4111-8111-111111111111';
const initial: QualificationSettings = {
  mqlDefinition: 'Asked about price',
  sqlDefinition: 'Booked a visit',
  reasons: ['No budget', 'Duplicate'],
};

const view = () =>
  renderIntl(
    <ToastProvider>
      <QualificationForm projectId={P} initial={initial} />
    </ToastProvider>,
    { extra: { qualification, projects } },
  );

describe('QualificationForm', () => {
  it('edits a definition, adds and removes a reason, and saves everything in one call', async () => {
    view();
    fireEvent.change(screen.getByLabelText('MQL means'), { target: { value: 'Sent a message' } });
    fireEvent.change(screen.getByLabelText('Add a reason'), { target: { value: 'Too far' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove No budget' }));
    expect(screen.getByRole('list', { name: 'Reasons' }).textContent).toBe('DuplicateToo far');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      projectId: P,
      mqlDefinition: 'Sent a message',
      sqlDefinition: 'Booked a visit',
      reasons: ['Duplicate', 'Too far'],
    });
    await screen.findByText('Changes saved');
  });

  it('refuses a duplicate reason (ignoring case) and removing the last one', async () => {
    view();
    fireEvent.change(screen.getByLabelText('Add a reason'), { target: { value: ' duplicate ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('That reason is already in the list.');
    const items = () =>
      within(screen.getByRole('list', { name: 'Reasons' })).getAllByRole('listitem');
    expect(items()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove No budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Duplicate' }));
    await screen.findByText('Keep at least one reason.');
    expect(items()).toHaveLength(1);
  });
});

describe('QualificationForm unsaved bar', () => {
  it('shows the bar only after a change, and Discard puts the saved values back', () => {
    view();
    expect(screen.queryByText('You have unsaved changes')).toBeNull();
    fireEvent.change(screen.getByLabelText('MQL means'), { target: { value: 'Other' } });
    expect(screen.getByText('You have unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect((screen.getByLabelText('MQL means') as HTMLTextAreaElement).value).toBe(
      'Asked about price',
    );
    expect(screen.queryByText('You have unsaved changes')).toBeNull();
  });

  it('clears the bar after a successful save', async () => {
    view();
    fireEvent.change(screen.getByLabelText('SQL means'), { target: { value: 'Signed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Changes saved');
    await waitFor(() => expect(screen.queryByText('You have unsaved changes')).toBeNull());
  });
});

describe('QualificationForm review', () => {
  it('keeps focus in the form after removing or adding a reason (the clicked button goes away or is disabled)', async () => {
    view();
    const input = screen.getByLabelText('Add a reason');
    fireEvent.click(screen.getByRole('button', { name: 'Remove No budget' }));
    await waitFor(() => expect(document.activeElement).toBe(input));
    (input as HTMLInputElement).blur();
    fireEvent.change(input, { target: { value: 'Too far' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it('shows an XSS-looking reason as text, never as markup', () => {
    renderIntl(
      <ToastProvider>
        <QualificationForm
          projectId={P}
          initial={{ ...initial, reasons: ['<img src=x onerror=alert(1)>'] }}
        />
      </ToastProvider>,
      { extra: { qualification, projects } },
    );
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });
});
