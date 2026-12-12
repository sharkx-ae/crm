// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import { DEFAULT_FILTERS, type LeadFilters, pairDays } from '../../lib/leads-url.ts';
import { renderIntl } from '../../test/render.tsx';
import { LeadsToolbar } from './leads-toolbar.tsx';

const setup = (filters: Partial<LeadFilters> = {}) => {
  const onChange = vi.fn();
  renderIntl(
    <LeadsToolbar
      filters={{ ...DEFAULT_FILTERS, ...filters }}
      sources={['meta']}
      owners={null}
      onChange={onChange}
    />,
    { extra: { leads, common } },
  );
  return onChange;
};
const from = () => screen.getByLabelText('From') as HTMLInputElement;
const to = () => screen.getByLabelText('To') as HTMLInputElement;

function Harness() {
  const [filters, setFilters] = useState<LeadFilters>(DEFAULT_FILTERS);
  return (
    <>
      <button
        type="button"
        onClick={() => setFilters({ ...DEFAULT_FILTERS, from: '2026-10-28', to: '2026-10-28' })}
      >
        go
      </button>
      <LeadsToolbar filters={filters} sources={['meta']} owners={null} onChange={vi.fn()} />
    </>
  );
}

describe('pairDays', () => {
  const none = { from: '', to: '' };
  it('the first date chosen is that one day', () => {
    expect(pairDays(none, { from: '2026-11-13' })).toEqual({
      from: '2026-11-13',
      to: '2026-11-13',
    });
    expect(pairDays(none, { to: '2026-11-13' })).toEqual({ from: '2026-11-13', to: '2026-11-13' });
  });
  it('the other end then makes a range', () => {
    const day = { from: '2026-11-13', to: '2026-11-13' };
    expect(pairDays(day, { to: '2026-11-20' })).toEqual({ from: '2026-11-13', to: '2026-11-20' });
    expect(pairDays(day, { from: '2026-11-01' })).toEqual({ from: '2026-11-01', to: '2026-11-13' });
  });
  it('an end that would cross the other pulls it along', () => {
    const range = { from: '2026-11-10', to: '2026-11-20' };
    expect(pairDays(range, { from: '2026-11-25' })).toEqual({
      from: '2026-11-25',
      to: '2026-11-25',
    });
    expect(pairDays(range, { to: '2026-11-02' })).toEqual({ from: '2026-11-02', to: '2026-11-02' });
  });
  it('clearing either end clears both', () => {
    const range = { from: '2026-11-10', to: '2026-11-20' };
    expect(pairDays(range, { from: '' })).toEqual(none);
    expect(pairDays(range, { to: '' })).toEqual(none);
    expect(pairDays(range, { from: '', to: '' })).toEqual(none);
  });
});

describe('the date filter in the Leads toolbar', () => {
  it('shows the days from the address', () => {
    setup({ from: '2026-11-10', to: '2026-11-20' });
    expect(from().value).toBe('2026-11-10');
    expect(to().value).toBe('2026-11-20');
  });

  it('choosing a date filters that day; choosing the other end makes a range', () => {
    const onChange = setup();
    fireEvent.change(from(), { target: { value: '2026-11-13' } });
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-13', to: '2026-11-13' });
    // the other input follows at once: no half-chosen range on screen
    expect(to().value).toBe('2026-11-13');
    fireEvent.change(to(), { target: { value: '2026-11-20' } });
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-11-13', to: '2026-11-20' });
  });

  it('"Clear dates" is offered only while dates are set, and clears both', async () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Clear dates' })).toBeNull();
  });

  it('clears both ends from the button', async () => {
    const onChange = setup({ from: '2026-11-10', to: '2026-11-20' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
    expect(onChange).toHaveBeenLastCalledWith({ from: '', to: '' });
    expect(from().value).toBe('');
    expect(to().value).toBe('');
  });

  it('follows the address when it changes from elsewhere (a link from the Overview)', async () => {
    renderIntl(<Harness />, { extra: { leads, common } });
    expect(from().value).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(from().value).toBe('2026-10-28');
    expect(to().value).toBe('2026-10-28');
  });
});
