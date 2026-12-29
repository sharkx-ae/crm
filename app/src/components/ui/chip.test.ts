import { describe, expect, it } from 'vitest';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { fakePhone } from '../../lib/testing/phone.ts';

const phone = fakePhone();
const { Chip } = await import('./chip.tsx');
const { StageChips } = await import('../pipeline/stage-chips.tsx');

// M24: in Light the chosen chip's tint is the page colour, so a check says which one is chosen, not colour alone.
describe('the chosen chip', () => {
  const chip = (selected: boolean) =>
    phone.show(Chip, { label: 'Open', selected, onPress: () => {} });

  it('has a check; another has none', () => {
    expect(chip(true).find('Svg')).toHaveLength(1);
    expect(chip(false).find('Svg')).toHaveLength(0);
  });
});

const column = (id: string, name: string) =>
  ({ stage: { id, name }, total: 2 }) as unknown as BoardColumn;

describe('the stage chips', () => {
  const show = () =>
    phone.show(StageChips, {
      columns: [column('a', 'Appointment booked'), column('b', 'Consultation done')],
      selected: 'a',
      onSelect: () => {},
    });
  const lines = (name: string) =>
    show()
      .all()
      .find((e) => e.props.children === name)?.props.numberOfLines;

  it('marks the chosen stage with a check', () => {
    expect(show().find('Svg')).toHaveLength(1);
  });

  it('cuts a long name at normal text size only: with large text it wraps', () => {
    expect(lines('Appointment booked')).toBe(1);
    phone.fontScale = 2;
    expect(lines('Appointment booked')).toBeUndefined();
    phone.fontScale = 1;
  });
});
