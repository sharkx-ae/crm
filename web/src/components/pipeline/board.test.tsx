// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import pipeline from '../../../messages/en/pipeline.json';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { Board } from './board.tsx';

const moveLeadStage = vi.fn(async (_input: unknown) => ({
  ok: true as const,
  data: { changed: true },
}));
vi.mock('../../lib/actions/pipeline.ts', () => ({
  moveLeadStage: (input: unknown) => moveLeadStage(input),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const P = '11111111-1111-4111-8111-111111111111';
const columns: BoardColumn[] = [
  {
    stage: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'New', position: 1 },
    total: 1,
    cards: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'Layla',
        campaign: null,
        status: 'new',
        ownerName: null,
      },
    ],
  },
  {
    stage: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Visit', position: 2 },
    total: 0,
    cards: [],
  },
];

function renderBoard(locale: 'en' | 'ar' = 'en') {
  return renderIntl(
    <ToastProvider>
      <Board projectId={P} columns={columns} />
    </ToastProvider>,
    { locale, extra: { pipeline, common, leads } },
  );
}

describe('pipeline board', () => {
  it('moves toward the next stage with ArrowRight in LTR', async () => {
    moveLeadStage.mockClear();
    renderBoard('en');
    fireEvent.keyDown(screen.getByRole('button', { name: /Layla/ }), { key: 'ArrowRight' });
    expect(moveLeadStage).toHaveBeenCalledWith({
      projectId: P,
      leadId: columns[0]?.cards[0]?.id,
      stageId: columns[1]?.stage.id,
    });
    await waitFor(() => {
      expect(screen.getByText('Moved to Visit. Status unchanged.')).toBeTruthy();
    });
  });

  it('mirrors the arrow in RTL', () => {
    moveLeadStage.mockClear();
    renderBoard('ar');
    fireEvent.keyDown(screen.getByRole('button', { name: /Layla/ }), { key: 'ArrowLeft' });
    expect(moveLeadStage).toHaveBeenCalledOnce();
    fireEvent.keyDown(screen.getByRole('button', { name: /Layla/ }), { key: 'ArrowRight' });
    expect(moveLeadStage).toHaveBeenCalledOnce();
  });
});
