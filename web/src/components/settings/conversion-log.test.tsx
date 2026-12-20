// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import conversion from '../../../messages/en/conversion.json';
import type { ConversionEventRow } from '../../contracts/conversion.ts';
import { renderIntl } from '../../test/render.tsx';
import type { StateFilter } from './conversion-log.tsx';
import { ConversionLog } from './conversion-log.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const P = '11111111-1111-4111-8111-111111111111';
const row = (o: Partial<ConversionEventRow>): ConversionEventRow => ({
  id: crypto.randomUUID(),
  leadId: '22222222-2222-4222-8222-222222222222',
  leadName: 'Sara Al Noor',
  status: 'mql',
  platform: 'meta',
  state: 'sent',
  attempts: 1,
  error: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  sentAt: '2026-11-01T10:00:20.000Z',
  ...o,
});

const view = (
  items: ConversionEventRow[],
  next: string | null = null,
  state: StateFilter = 'all',
) =>
  renderIntl(
    <ConversionLog projectId={P} page={{ items, nextCursor: next }} state={state} cursor={false} />,
    { extra: { conversion } },
  );

describe('ConversionLog', () => {
  it('shows a sent, a failed and a skipped row with the state as text, not only colour', () => {
    view([
      row({}),
      row({ state: 'failed', attempts: 1, error: 'http_400_code_100', sentAt: null }),
      row({ state: 'skipped', attempts: 0, error: 'no dataset', sentAt: null }),
    ]);
    const table = screen.getByRole('table', { name: 'Conversion events' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0] as HTMLElement).getByText('Sent')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText('Failed')).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement).getByText('The platform refused it (http_400_code_100)'),
    ).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText('Skipped')).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText('No Meta dataset set up')).toBeTruthy();
  });

  it('has no button: it is read-only', () => {
    view([row({})]);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows an id when the lead has no name, and an empty state with no rows', () => {
    const { unmount } = view([row({ leadName: null })]);
    expect(screen.getAllByText('Lead 22222222').length).toBeGreaterThan(0);
    unmount();
    view([]);
    expect(screen.getByText('No conversion events yet')).toBeTruthy();
  });

  it('also lists each event as a stacked row for a phone, with the state as text', () => {
    view([row({ state: 'failed', error: 'network', sentAt: null })]);
    const list = screen.getByRole('list', { name: 'Conversion events' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('Failed')).toBeTruthy();
    expect(within(list).getByText('The platform did not answer')).toBeTruthy();
  });

  it('links the filter and Older events by URL', () => {
    view([row({})], 'abc', 'failed');
    expect(screen.getByRole('link', { name: 'Failed' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('link', { name: 'Sent' }).getAttribute('href')).toBe(
      `/p/${P}/settings/conversion?state=sent`,
    );
    expect(screen.getByRole('link', { name: 'Older events' }).getAttribute('href')).toBe(
      `/p/${P}/settings/conversion?state=failed&cursor=abc`,
    );
  });
});
