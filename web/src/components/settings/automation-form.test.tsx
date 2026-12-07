// @vitest-environment jsdom

import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import automation from '../../../messages/en/automation.json';
import type { AutomationSettings } from '../../contracts/automation.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { AutomationForm } from './automation-form.tsx';

const save = vi.fn(
  async (
    input: AutomationSettings & { projectId: string },
  ): Promise<{ ok: true; data: AutomationSettings } | { ok: false; error: { code: string } }> => ({
    ok: true,
    data: { roundRobin: input.roundRobin, firstReplyMinutes: input.firstReplyMinutes },
  }),
);
vi.mock('../../lib/actions/automation.ts', () => ({
  saveAutomation: (input: AutomationSettings & { projectId: string }) => save(input),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const P = '11111111-1111-4111-8111-111111111111';

const view = (initial: AutomationSettings = { roundRobin: true, firstReplyMinutes: 15 }) =>
  renderIntl(
    <ToastProvider>
      <AutomationForm projectId={P} initial={initial} />
    </ToastProvider>,
    { extra: { automation } },
  );

describe('AutomationForm', () => {
  it('turns round-robin off, sets 30 minutes, and saves both in one call', async () => {
    view();
    expect(screen.getByRole('link', { name: 'Business hours' }).getAttribute('href')).toBe(
      `/p/${P}/settings/hours`,
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Round-robin assignment' }));
    fireEvent.change(screen.getByLabelText('First reply window (minutes)'), {
      target: { value: '30' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      projectId: P,
      roundRobin: false,
      firstReplyMinutes: 30,
    });
    await screen.findByText('Automation saved');
    // The label stays "Saving..." until the transition finishes. Wait for it to return.
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
  });
});
