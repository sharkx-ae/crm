// @vitest-environment jsdom

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import automation from '../../../messages/en/automation.json';
import type { AutomationRule } from '../../contracts/automation.ts';
import { renderIntl } from '../../test/render.tsx';
import { chooseOption } from '../../test/select.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { RulesCard } from './rules-card.tsx';

const create = vi.fn(
  async (input: { projectId: string }): Promise<{ ok: true; data: AutomationRule }> => ({
    ok: true,
    data: ruleFrom(input),
  }),
);
vi.mock('../../lib/actions/automation.ts', () => ({
  createAutomationRule: (input: { projectId: string }) => create(input),
  setAutomationRuleEnabled: vi.fn(),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const P = '11111111-1111-4111-8111-111111111111';
const STAGE = '33333333-3333-4333-8333-333333333333';

function ruleFrom(input: { projectId: string }): AutomationRule {
  const { projectId: _projectId, ...body } = input as {
    projectId: string;
    trigger: AutomationRule['trigger'];
    conditions: AutomationRule['conditions'];
    actions: AutomationRule['actions'];
    enabled: boolean;
  };
  return {
    ...body,
    id: '22222222-2222-4222-8222-222222222222',
    runCount: 0,
    createdAt: '2026-12-05T00:00:00.000Z',
  } as AutomationRule;
}

const view = () =>
  renderIntl(
    <ToastProvider>
      <RulesCard
        projectId={P}
        rules={[]}
        stages={[{ id: STAGE, name: 'New', position: 1, leadCount: 0 }]}
      />
    </ToastProvider>,
    { extra: { automation } },
  );

describe('RulesCard', () => {
  beforeEach(() => {
    create.mockClear();
  });

  it('shows the empty copy, then saves Meta and Google in source order', async () => {
    const user = userEvent.setup();
    view();
    expect(screen.getByText('No rules yet')).toBeTruthy();
    expect(screen.getByText('A rule runs on its own when its trigger matches.')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Meta' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Add rule' }).className).toContain('border-role-ink');

    await user.click(screen.getByRole('checkbox', { name: 'Google' }));
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({
      projectId: P,
      enabled: true,
      trigger: 'new_lead',
      conditions: { sources: ['meta', 'google'] },
      actions: [{ kind: 'notify' }],
    });
    expect(screen.queryByText('No rules yet')).toBeNull();
    expect(screen.getByText('New lead from Meta, Google. Notify the owner.')).toBeTruthy();
  });

  it('rejects an empty source list, a bad wait, and a blank task title', async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('checkbox', { name: 'Meta' }));
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getByRole('alert').textContent).toBe('Choose at least one source.');
    expect(create).not.toHaveBeenCalled();

    await chooseOption(screen.getByRole('combobox', { name: 'When' }), 'No reply');
    await user.clear(screen.getByLabelText('Minutes'));
    await user.type(screen.getByLabelText('Minutes'), '0');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number from 1 to 240.');
    expect(create).not.toHaveBeenCalled();

    await chooseOption(screen.getByRole('combobox', { name: 'When' }), 'Unreviewed');
    await user.clear(screen.getByLabelText('Hours'));
    await user.type(screen.getByLabelText('Hours'), '200');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number from 1 to 168.');

    await user.clear(screen.getByLabelText('Hours'));
    await user.type(screen.getByLabelText('Hours'), '24');
    await chooseOption(screen.getByRole('combobox', { name: 'Then' }), 'Create task');
    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a task title.');
    expect(create).not.toHaveBeenCalled();
  });
});
