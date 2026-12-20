// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import pipeline from '../../../messages/en/pipeline.json';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { messages, renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { Board } from './board.tsx';

const moveLeadStage = vi.fn(
  async (
    _input: unknown,
  ): Promise<
    { ok: true; data: { changed: boolean } } | { ok: false; error: { code: string } }
  > => ({
    ok: true,
    data: { changed: true },
  }),
);
vi.mock('../../lib/actions/pipeline.ts', () => ({
  moveLeadStage: (input: unknown) => moveLeadStage(input),
}));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('../../lib/use-events-refresh.ts', () => ({ useEventsRefresh: vi.fn() }));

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

const won: BoardColumn = {
  stage: { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Won', position: 3 },
  total: 0,
  cards: [],
};

function columnId(name: RegExp): string | null {
  return (
    screen
      .getByRole('button', { name })
      .closest('[data-stage-id]')
      ?.getAttribute('data-stage-id') ?? null
  );
}

function renderBoard(locale: 'en' | 'ar' = 'en', cols: BoardColumn[] = columns, filtered = false) {
  return renderIntl(
    <ToastProvider>
      <Board projectId={P} columns={cols} filtered={filtered} />
    </ToastProvider>,
    { locale, extra: { pipeline, common, leads } },
  );
}

describe('pipeline board', () => {
  it('a moved card is shown first in its new column, ahead of the cards already there', async () => {
    const withCards: BoardColumn[] = [
      columns[0] as BoardColumn,
      {
        stage: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Visit', position: 2 },
        total: 2,
        cards: [
          { id: 'e1', name: 'Omar', campaign: null, status: 'mql', ownerName: null },
          { id: 'e2', name: 'Sara', campaign: null, status: 'sql', ownerName: null },
        ],
      },
    ];
    renderBoard('en', withCards);
    fireEvent.keyDown(screen.getByRole('button', { name: /Drag Layla/ }), { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByText('Moved to Visit. Status unchanged.')).toBeTruthy());
    const visit = document.querySelector('[data-stage-id="cccccccc-cccc-4ccc-8ccc-cccccccccccc"]');
    const names = [
      ...(visit?.querySelectorAll('[aria-label^="Drag"],button[aria-label*="Drag"]') ?? []),
    ].map((b) => b.getAttribute('aria-label') ?? '');
    expect(names.map((n) => /Drag (\w+)/.exec(n)?.[1])).toEqual(['Layla', 'Omar', 'Sara']);
  });

  it('moves toward the next stage with ArrowRight in LTR', async () => {
    moveLeadStage.mockClear();
    renderBoard('en');
    fireEvent.keyDown(screen.getByRole('button', { name: /Drag Layla/ }), { key: 'ArrowRight' });
    expect(moveLeadStage).toHaveBeenCalledWith({
      projectId: P,
      leadId: columns[0]?.cards[0]?.id,
      stageId: columns[1]?.stage.id,
    });
    await waitFor(() => {
      expect(screen.getByText('Moved to Visit. Status unchanged.')).toBeTruthy();
    });
  });

  it('mirrors the arrow in RTL and keeps the first stage first in the row', () => {
    moveLeadStage.mockClear();
    renderBoard('ar');
    fireEvent.keyDown(screen.getByRole('button', { name: /Drag Layla/ }), { key: 'ArrowLeft' });
    expect(moveLeadStage).toHaveBeenCalledOnce();
    // In RTL the right arrow goes back a stage: the card is now in the second column, so it returns.
    fireEvent.keyDown(screen.getByRole('button', { name: /Drag Layla/ }), { key: 'ArrowRight' });
    expect(moveLeadStage).toHaveBeenCalledTimes(2);
    expect(moveLeadStage).toHaveBeenLastCalledWith({
      projectId: P,
      leadId: columns[0]?.cards[0]?.id,
      stageId: columns[0]?.stage.id,
    });
    const ids = [...document.querySelectorAll('[data-stage-id]')].map((node) =>
      node.getAttribute('data-stage-id'),
    );
    expect(ids).toEqual([columns[0]?.stage.id, columns[1]?.stage.id]);
    expect(document.querySelector('[aria-label="Pipeline"]')?.className).not.toContain(
      'flex-row-reverse',
    );
  });

  it('moves the card with the keyboard, then one more column on the next arrow', async () => {
    moveLeadStage.mockClear();
    const cols = [...columns, won];
    renderBoard('en', cols);
    const grab = () => screen.getByRole('button', { name: /Drag Layla/ });
    fireEvent.keyDown(grab(), { key: 'ArrowRight' });
    await waitFor(() => {
      expect(columnId(/Drag Layla/)).toBe(cols[1]?.stage.id);
      expect(screen.getByText('Moved to Visit. Status unchanged.')).toBeTruthy();
    });
    fireEvent.keyDown(grab(), { key: 'ArrowRight' });
    await waitFor(() => {
      expect(columnId(/Drag Layla/)).toBe(won.stage.id);
      expect(screen.getByText('Moved to Won. Status unchanged.')).toBeTruthy();
    });
    expect(moveLeadStage).toHaveBeenCalledTimes(2);
    expect(moveLeadStage).toHaveBeenLastCalledWith({
      projectId: P,
      leadId: columns[0]?.cards[0]?.id,
      stageId: won.stage.id,
    });
  });

  it('drops the card on another column', async () => {
    moveLeadStage.mockClear();
    renderBoard('en');
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function rectOf(this: HTMLElement) {
        const id = this.getAttribute('data-stage-id');
        const left = id === columns[1]?.stage.id ? 100 : 0;
        return {
          x: left,
          y: 0,
          left,
          right: left + 100,
          top: 0,
          bottom: 80,
          width: 100,
          height: 80,
          toJSON() {
            return {};
          },
        } as DOMRect;
      });
    const grab = screen.getByRole('button', { name: /Drag Layla/ });
    fireEvent.pointerDown(grab, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(grab, { clientX: 30, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(grab, { clientX: 150, clientY: 10, pointerId: 1 });
    await waitFor(() => {
      expect(columnId(/Drag Layla/)).toBe(columns[1]?.stage.id);
    });
    rect.mockRestore();
  });

  it('puts the card back when the move fails', async () => {
    moveLeadStage.mockReset();
    moveLeadStage.mockResolvedValue({ ok: false, error: { code: 'CONFLICT' } });
    renderBoard('en');
    fireEvent.keyDown(screen.getByRole('button', { name: /Drag Layla/ }), { key: 'ArrowRight' });
    await waitFor(() => {
      expect(columnId(/Drag Layla/)).toBe(columns[0]?.stage.id);
    });
    expect(screen.queryByText('Moved to Visit. Status unchanged.')).toBeNull();
    moveLeadStage.mockResolvedValue({ ok: true, data: { changed: true } });
  });

  it('moves a card with the Move to menu, and the current stage cannot be picked', async () => {
    moveLeadStage.mockClear();
    renderBoard('en');
    const trigger = screen.getByRole('button', { name: 'Move to' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    const here = await screen.findByRole('menuitem', { name: 'Move to New' });
    expect(here.getAttribute('data-disabled')).not.toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to Visit' }));
    await waitFor(() => expect(columnId(/Drag Layla/)).toBe(columns[1]?.stage.id));
    expect(moveLeadStage).toHaveBeenCalledWith({
      projectId: P,
      leadId: columns[0]?.cards[0]?.id,
      stageId: columns[1]?.stage.id,
    });
  });

  it('shows a quiet line in an empty column and a stage switcher with counts', () => {
    renderBoard('en');
    expect(screen.getAllByText('No leads in this stage')).toHaveLength(1);
    const switcher = screen.getByRole('navigation', { name: 'Stages' });
    expect(switcher.querySelector('[aria-current="true"]')?.textContent).toContain('New');
    expect(screen.getByRole('button', { name: 'Visit, 0 leads' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New, 1 lead' })).toBeTruthy();
  });

  it('shows the empty board message when no stage has a lead', () => {
    renderBoard(
      'en',
      columns.map((c) => ({ ...c, total: 0, cards: [] })),
    );
    expect(screen.getByText('No leads yet')).toBeTruthy();
    expect(screen.getByText('New leads appear here as soon as they arrive.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Clear filters' })).toBeNull();
  });

  it('offers Clear filters when the filters hide everything', () => {
    renderBoard(
      'en',
      columns.map((c) => ({ ...c, total: 0, cards: [] })),
      true,
    );
    expect(screen.getByText('No leads match these filters')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Clear filters' }).getAttribute('href')).toBe(
      `/p/${P}/pipeline`,
    );
  });

  it('drops a card that disappeared after a refresh', () => {
    const view = renderBoard('en');
    expect(screen.getByRole('button', { name: /Drag Layla/ })).toBeTruthy();
    view.rerender(
      <NextIntlClientProvider locale="en" messages={{ ...messages, pipeline, common, leads }}>
        <ToastProvider>
          <Board
            projectId={P}
            columns={columns.map((c) => ({ ...c, total: 0, cards: [] }))}
            filtered={false}
          />
        </ToastProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole('button', { name: /Drag Layla/ })).toBeNull();
  });
});
