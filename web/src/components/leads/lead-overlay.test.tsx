// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { LeadsPage } from '../../contracts/leads.ts';
import { LeadOverlayProvider, useLeadPatch } from './lead-overlay.tsx';

const row = (id: string, status: 'new' | 'mql' | 'sql' | 'not_qualified') => ({
  id,
  status,
  reason: null,
  ownerId: null,
  ownerName: null,
});
const page = (rows: ReturnType<typeof row>[], counts: LeadsPage['counts']) =>
  ({
    view: 'staff',
    rows,
    counts,
    total: rows.length,
    sources: [],
    owners: [],
  }) as unknown as LeadsPage;

const counts = { all: 2, unreviewed: 2, mql: 0, sql: 0, not_qualified: 0 };
let api: ReturnType<typeof useLeadPatch>;
function Grab() {
  api = useLeadPatch();
  return null;
}
const view = (data: LeadsPage) => (
  <LeadOverlayProvider data={data} detail={null}>
    {(shown) => (
      <>
        <Grab />
        <p data-testid="out">
          {shown.data.counts.unreviewed}/{shown.data.counts.mql}/
          {shown.data.rows
            .map((r) => `${r.status}:${(r as { ownerName?: string | null }).ownerName ?? '-'}`)
            .join(',')}
        </p>
      </>
    )}
  </LeadOverlayProvider>
);

describe('lead overlay', () => {
  afterEach(cleanup);
  it('shows a mark and an owner at once, moves the counts, and gives them back on revert', () => {
    render(view(page([row('a', 'new'), row('b', 'new')], counts)));
    expect(screen.getByTestId('out').textContent).toBe('2/0/new:-,new:-');
    act(() => api.patch('a', 'new', { status: 'mql' }));
    act(() => api.patch('a', undefined, { ownerId: 'o1', ownerName: 'Sana' }));
    expect(screen.getByTestId('out').textContent).toBe('1/1/mql:Sana,new:-');
    act(() => api.revert('a'));
    expect(screen.getByTestId('out').textContent).toBe('2/0/new:-,new:-');
  });

  it('drops a patch once the server data agrees with it, so the counts are not counted twice', () => {
    const { rerender } = render(view(page([row('a', 'new'), row('b', 'new')], counts)));
    act(() => api.patch('a', 'new', { status: 'sql' }));
    expect(screen.getByTestId('out').textContent).toBe('1/0/sql:-,new:-');
    rerender(view(page([row('a', 'sql'), row('b', 'new')], { ...counts, unreviewed: 1, sql: 1 })));
    expect(screen.getByTestId('out').textContent).toBe('1/0/sql:-,new:-');
  });

  it('a deleted lead leaves the rows, its tab and All, and the total; a revert brings it back', () => {
    render(view(page([row('a', 'new'), row('b', 'new')], counts)));
    act(() => api.patch('a', undefined, { deleted: true }));
    expect(screen.getByTestId('out').textContent).toBe('1/0/new:-');
    act(() => api.revert('a'));
    expect(screen.getByTestId('out').textContent).toBe('2/0/new:-,new:-');
  });

  it('a deleted lead stays gone until the server data no longer holds it', () => {
    const { rerender } = render(view(page([row('a', 'new'), row('b', 'new')], counts)));
    act(() => api.patch('a', undefined, { deleted: true }));
    rerender(view(page([row('a', 'new'), row('b', 'new')], counts)));
    expect(screen.getByTestId('out').textContent).toBe('1/0/new:-');
    rerender(view(page([row('b', 'new')], { ...counts, all: 1, unreviewed: 1 })));
    expect(screen.getByTestId('out').textContent).toBe('1/0/new:-');
  });
});
