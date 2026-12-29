import { describe, expect, it, vi } from 'vitest';
import type { El } from '../testing/hooks.ts';
import { fakePhone, person, settle } from '../testing/phone.ts';

// Small card rules of M24 S2 that a review found broken on single screens.
const phone = fakePhone();
const { EntryCard } = await import('../../components/audit/entry-card.tsx');
const { ClientCard } = await import('../../components/clients/client-card.tsx');
const { StageRow } = await import('../../components/stages/stage-row.tsx');
const { TextField } = await import('../../components/ui/text-field.tsx');
const { default: TicketStatusSheet } = await import('../../app/ticket-status.tsx');
const { default: PipelineFilters } = await import('../../app/pipeline-filters.tsx');
const { layout } = await import('../../theme/theme.ts');

const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, unknown>);
const styles = (els: El[]) => els.map((e) => flat(e.props.style));

describe('card rules', () => {
  it('sets the time of an audit entry on the line of what happened', () => {
    const s = phone.show(EntryCard, {
      entry: { action: 'lead.update', actorName: 'Person', projectName: 'Palm Fitness' },
      time: '12:00',
    });
    const row = flat(s.find('View').find((v) => v.props.accessible)?.props.style);
    expect(row.alignItems).toBe('flex-start');
  });

  it('keeps a card menu as far in as the card’s content', () => {
    const card = phone.show(ClientCard, {
      row: {
        id: '00000000-0000-4000-8000-0000000000a1',
        name: 'Palm Fitness',
        city: null,
        industry: null,
        leads7d: 1,
        leads28d: 2,
        leadsAll: 3,
        integrations: [],
        hasFavicon: false,
        faviconAt: null,
      },
      onOpen: () => {},
      onActions: () => {},
    });
    expect(styles(card.find('View'))).toContainEqual(
      expect.objectContaining({ position: 'absolute', top: layout.card, end: layout.card }),
    );
    const stage = phone.show(StageRow, {
      stage: { id: 's', name: 'New', leadCount: 1 },
      number: 1,
      disabled: false,
      onMenu: () => {},
    });
    expect(styles(stage.find('View'))[0]?.paddingEnd).toBe(layout.card);
  });

  it('keeps the ring of a text field outside the field, so its edges line up', () => {
    const s = phone.show(TextField, { label: 'Name', value: '' });
    expect(styles(s.find('View'))).toContainEqual(
      expect.objectContaining({ borderWidth: 3, marginHorizontal: -3 }),
    );
  });

  it('ticks the current status of a ticket once', () => {
    phone.me = person('manager');
    phone.params = { id: 't', projectId: 'p', current: 'open' };
    const s = phone.show(TicketStatusSheet);
    expect(s.find('Svg')).toHaveLength(1);
  });

  it('puts From and To under each other with large text, so no date is cut', async () => {
    phone.me = person('manager');
    phone.api = { board: vi.fn(async () => undefined) };
    const whole = async () => {
      const s = phone.show(PipelineFilters);
      await settle();
      return styles(s.find('View')).filter((x) => x.flexBasis === '100%').length;
    };
    expect(await whole()).toBe(0);
    phone.fontScale = 2;
    expect(await whole()).toBe(2);
    phone.fontScale = 1;
  });
});
