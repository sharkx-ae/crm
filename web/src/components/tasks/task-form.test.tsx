// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import tasks from '../../../messages/en/tasks.json';
import type { Task } from '../../contracts/tasks.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { TaskForm } from './task-form.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../lib/actions/tasks.ts', () => ({ createTask: vi.fn(), updateTask: vi.fn() }));

const ID = '11111111-1111-4111-8111-111111111111';
const saved: Task = {
  id: ID,
  projectId: ID,
  leadId: null,
  leadName: null,
  title: 'Call Sara',
  dueAt: '2030-01-01T05:30:00.000Z',
  due: '2030-01-01T09:30',
  doneAt: null,
  assigneeId: ID,
  assigneeName: 'Rami',
  overdue: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

function show(task?: Task) {
  renderIntl(
    <ToastProvider>
      <TaskForm
        open
        onOpenChange={vi.fn()}
        projectId={ID}
        assignees={[{ id: ID, name: 'Rami' }]}
        timezone="Asia/Dubai"
        {...(task ? { task } : {})}
      />
    </ToastProvider>,
    { extra: { tasks } },
  );
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('task form due date and time', () => {
  it('an edit that starts from a saved due time can be saved (the date and time pass validation)', () => {
    show(saved);
    expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe('2030-01-01');
    expect((screen.getByLabelText('Due time') as HTMLInputElement).value).toBe('09:30');
    expect(button('Save changes').disabled).toBe(false);
  });

  it('a malformed date or a missing time keeps Save off', () => {
    show(saved);
    fireEvent.change(screen.getByLabelText('Due time'), { target: { value: '' } });
    expect(button('Save changes').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Due time'), { target: { value: '10:15' } });
    expect(button('Save changes').disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '' } });
    expect(button('Save changes').disabled).toBe(true);
  });
});
