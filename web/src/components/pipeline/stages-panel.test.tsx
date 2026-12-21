// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import pipeline from '../../../messages/en/pipeline.json';
import projects from '../../../messages/en/projects.json';
import type { Stage } from '../../contracts/pipeline.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { StagesPanel } from './stages-panel.tsx';

const reorder = vi.fn(async (_: { ids: string[] }) => ({ ok: true as const, data: {} }));
vi.mock('../../lib/actions/pipeline.ts', () => ({
  createStage: vi.fn(),
  deleteStage: vi.fn(),
  renameStage: vi.fn(),
  reorderStages: (i: { ids: string[] }) => reorder(i),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const P = '11111111-1111-4111-8111-111111111111';
const stage = (n: number, name: string): Stage => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  name,
  position: n,
  leadCount: n,
});
const stages = [stage(1, 'New'), stage(2, 'Contacted'), stage(3, 'Visit')];

const view = () =>
  renderIntl(
    <ToastProvider>
      <StagesPanel projectId={P} stages={stages} />
    </ToastProvider>,
    { extra: { pipeline, projects } },
  );

describe('StagesPanel', () => {
  it('Move down in the row menu reorders the stages', async () => {
    view();
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Actions for New' }));
    await u.click(await screen.findByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    expect(reorder.mock.calls[0]?.[0].ids).toEqual([stages[1]?.id, stages[0]?.id, stages[2]?.id]);
  });

  it('Move up in the row menu moves a stage above its neighbour', async () => {
    reorder.mockClear();
    view();
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Actions for Visit' }));
    await u.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    expect(reorder.mock.calls[0]?.[0].ids).toEqual([stages[0]?.id, stages[2]?.id, stages[1]?.id]);
  });
});
