import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { type El, elements } from '../testing/hooks.ts';
import { fakePhone, settle } from '../testing/phone.ts';

// M24 S5: every sheet is as tall as its content, at most 90 % of the window.
const phone = fakePhone();
const { SheetContent, compactSheetOptionsFor, sheetOptionsFor } = await import(
  '../../components/layout/sheet.tsx'
);
const { themes } = await import('../../theme/theme.ts');

const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : ((style || {}) as Record<string, unknown>);
const title = 'A title';
const draw = (props: object = {}) => {
  const s = phone.show(SheetContent, { title, children: 'the content', ...props });
  const views = s.find('View');
  const scroll = s.find('ScrollView')[0] as El;
  const inside = elements(scroll.props.children);
  return {
    s,
    page: flat(views[0]?.props.style),
    body: flat(views[1]?.props.style),
    scroll: flat(scroll.props.style),
    content: flat(scroll.props.contentContainerStyle),
    footer: flat(views.find((v) => flat(v.props.style).paddingTop === 16)?.props.style),
    inScroll: inside,
  };
};
afterEach(() => {
  phone.size = { width: 390, height: 844 };
});

describe('the sheet on a phone', () => {
  it('is sized by the system to its content, with no fixed share of the screen', () => {
    for (const options of [sheetOptionsFor, compactSheetOptionsFor]) {
      expect(options('compact', themes.dark).sheetAllowedDetents).toBe('fitToContents');
      expect(options('medium', themes.dark).presentation).toBe('transparentModal');
    }
  });

  it('takes its content’s height, limited to 90 % of the window', () => {
    const { page, body, scroll } = draw();
    expect(body).toEqual({ maxHeight: Math.floor(844 * 0.9), height: undefined, paddingBottom: 0 });
    // Nothing may stretch it: a `flex: 1` in a sheet sized from its content gives it no height at all.
    for (const style of [page, body]) expect(style.flex).toBeUndefined();
    expect(scroll).toMatchObject({ flexGrow: 0, flexShrink: 1 });
  });

  it('keeps the title and the buttons out of the scrolling part', () => {
    const { s, inScroll } = draw({ footer: { type: 'Pressable', props: { title: 'Save' } } });
    expect(s.text()).toContain(title);
    expect(inScroll.some((e) => e.props.children === title)).toBe(false);
    expect(inScroll.some((e) => e.props.title === 'Save')).toBe(false);
  });

  it('has 20 at the sides, 16 before the buttons and 16 below them', () => {
    const withButtons = draw({ footer: 'Save' });
    expect(withButtons.content).toMatchObject({ paddingHorizontal: 20 });
    expect(withButtons.content.paddingBottom).toBeUndefined();
    expect(withButtons.footer).toMatchObject({
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 16,
    });
    expect(draw().content.paddingBottom).toBe(16);
  });

  it('opens a long list at the full height and holds it there', () => {
    const { body, scroll } = draw({ tall: true });
    expect(body.height).toBe(Math.floor(844 * 0.9));
    expect(scroll.flexGrow).toBe(1);
  });

  it('is a dialog from 600 wide, as tall as its content', () => {
    phone.size = { width: 800, height: 1000 };
    const { body } = draw();
    expect(body).toMatchObject({ maxHeight: 900, maxWidth: 480, height: undefined });
  });
});

describe('the long lists', () => {
  const src = (file: string) => readFileSync(`src/app/${file}.tsx`, 'utf8');
  it.each([
    ['hours-zone', /title=\{t\('projectSettings\.hours\.timezone'\)\} tall>/],
    ['project-picker', /tall=\{options\.length >= LONG_FROM\}/],
    ['reports-filters', /tall=\{campaigns\.length >= SEARCH_FROM\}/],
  ])('%s opens at the full height', (file, tall) => {
    expect(src(file)).toMatch(tall);
  });
});

describe('the sheet routes', () => {
  const layout = readFileSync('src/app/_layout.tsx', 'utf8');
  const routes = [...layout.matchAll(/name="([^"]+)" options=\{(?:sheet|compactSheet)\}/g)].map(
    (m) => m[1] as string,
  );
  it('each draws SheetContent or a sheet made of it', () => {
    expect(routes.length).toBeGreaterThan(30);
    const none = routes.filter(
      (r) => !/SheetContent|<(Gone|Closed)Sheet/.test(readFileSync(`src/app/${r}.tsx`, 'utf8')),
    );
    expect(none).toEqual([]);
  });

  it('a sheet opened by a link without permission still has a height', async () => {
    const { NotFoundScreen } = await import('../../components/layout/not-found.tsx');
    const s = phone.show(NotFoundScreen);
    await settle();
    expect(flat(s.find('View')[0]?.props.style).minHeight).toBeGreaterThan(0);
  });
});
