import { describe, expect, it } from 'vitest';
import type { El } from '../../lib/testing/hooks.ts';
import { fakePhone } from '../../lib/testing/phone.ts';
import { themes } from '../../theme/theme.ts';

const phone = fakePhone();
const { StatusLabel } = await import('./status-label.tsx');
const { StageSnapshot } = await import('../overview/panels.tsx');
const { MappingCard } = await import('../conversion/mapping-card.tsx');
const { TicketStatusPill } = await import('../support/ticket-status.tsx');

const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, unknown>);
/** What stands directly in a row. */
const inRow = (row: El) =>
  [row.props.children]
    .flat()
    .filter(Boolean)
    .map((c) => (c as El).type);

// The pill aligns itself to the start of a column. Straight in a row that lifts it above the line of its neighbours, so
// there it stands in a box of its own (M24 S2).
describe('a status pill in a row', () => {
  it('stands in its own box in a row of Stage snapshot', () => {
    const s = phone.show(StageSnapshot, {
      by: { new: 1, mql: 0, sql: 0, notQualified: 0 },
      onOpen: () => {},
    });
    const rows = s.find('Pressable');
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(inRow(row)).not.toContain(StatusLabel);
  });

  it('and in the switch row of a mapping card', () => {
    const s = phone.show(MappingCard, {
      status: 'mql',
      draft: { enabled: true, metaEvent: '', googleEvent: '' },
      disabled: false,
      onChange: () => {},
    });
    const row = s.find('Pressable')[0] as El;
    expect(inRow(row)).not.toContain(StatusLabel);
  });

  it('wraps its words with large text, so "Not qualified" is never cut', () => {
    const lines = () =>
      phone
        .show(StatusLabel, { status: 'not_qualified' })
        .all()
        .find((e) => e.props.numberOfLines !== undefined || e.props.children === 'Not qualified')
        ?.props.numberOfLines;
    expect(lines()).toBe(1);
    phone.fontScale = 2;
    expect(lines()).toBeUndefined();
    phone.fontScale = 1;
  });
});

// In Light the fill of a ticket's pill is the page colour: without an edge it has no shape (M24).
describe('the status pill of a ticket', () => {
  it.each(['open', 'in_progress', 'resolved'] as const)('%s has an edge in Light', (status) => {
    const pill = flat(phone.show(TicketStatusPill, { status }).find('View')[0]?.props.style);
    expect(pill.borderWidth).toBe(1);
    expect(pill.borderColor).toBe(status === 'open' ? themes.light.neutral : themes.light.pillEdge);
    expect(themes.light.pillEdge).not.toBe('transparent');
  });
});
