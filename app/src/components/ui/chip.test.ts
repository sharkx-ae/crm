import { describe, expect, it } from 'vitest';
import type { BoardColumn } from '../../contracts/pipeline.ts';
import { fakePhone } from '../../lib/testing/phone.ts';
import { themes } from '../../theme/theme.ts';

const phone = fakePhone();
const { Chip } = await import('./chip.tsx');
const { ThemeProvider } = await import('../../theme/theme-context.tsx');
const { StageChips } = await import('../pipeline/stage-chips.tsx');

const flat = (style: unknown): Record<string, number | string> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, number | string>);
/** What the edge and the padding take together, across and down: the same for both means the same size. */
const taken = (s: Record<string, number | string>) => [
  Number(s.borderWidth) + Number(s.paddingHorizontal),
  Number(s.borderWidth) + Number(s.paddingVertical),
];

// M24: in Light the chosen chip's tint is the page colour, so a thicker edge says which one is chosen, not colour alone.
// Its size must not change on a tap, or a wrapped row of chips re-flows under the finger.
describe.each(['light', 'dark'] as const)('the chosen chip in %s', (theme) => {
  const chip = (selected: boolean) =>
    phone.show(ThemeProvider, {
      initial: theme,
      save: () => {},
      children: { type: Chip, props: { label: 'Open', selected, onPress: () => {} } },
    });
  const box = (selected: boolean) => flat(chip(selected).find('Pressable')[0]?.props.style);

  it('has an edge twice as thick, not only other colours', () => {
    expect(box(false).borderWidth).toBe(1);
    expect(box(true).borderWidth).toBe(2);
    expect(box(true).borderColor).toBe(themes[theme].accent);
  });

  it('has the same size as the others', () => {
    expect(taken(box(true))).toEqual(taken(box(false)));
    // nothing is added inside it either
    expect(chip(true).find('Svg')).toHaveLength(0);
    expect(chip(true).words()).toEqual(chip(false).words());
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

  it('marks the chosen stage with a thicker edge and keeps its size', () => {
    const [chosen, other] = show()
      .find('Pressable')
      .map((e) => flat(e.props.style));
    expect([chosen?.borderWidth, other?.borderWidth]).toEqual([2, 1]);
    expect(taken(chosen ?? {})).toEqual(taken(other ?? {}));
    expect(show().find('Svg')).toHaveLength(0);
  });

  it('cuts a long name at normal text size only: with large text it wraps', () => {
    expect(lines('Appointment booked')).toBe(1);
    phone.fontScale = 2;
    expect(lines('Appointment booked')).toBeUndefined();
    phone.fontScale = 1;
  });
});
