import { describe, expect, it } from 'vitest';
import {
  findColorLiteral,
  findConsole,
  findFixedColors,
  findHardcoded,
  findPhysical,
  findUseMeOutsideGuard,
} from './rules.mjs';

describe('findPhysical', () => {
  it.each([
    'marginLeft: 8,',
    'paddingRight: 12',
    'borderLeftWidth: 1',
    'borderTopRightRadius: 14',
    'left: 0,',
    'right: 16',
    "textAlign: 'left'",
    "flexDirection: 'row-reverse'",
  ])('flags %s', (line) => {
    expect(findPhysical(line).length).toBeGreaterThan(0);
  });

  it.each([
    'marginStart: 8,',
    'paddingHorizontal: 12',
    'borderStartWidth: 1',
    'start: 0,',
    "textAlign: 'center'",
    "flexDirection: 'row'",
    'const leftover = 3; // left: not a style',
    'foo.left = 1',
  ])('allows %s', (line) => {
    expect(findPhysical(line)).toEqual([]);
  });
});

describe('findColorLiteral', () => {
  it('flags hex and rgb literals, allows role access and comments', () => {
    expect(findColorLiteral("color: '#FFFEFF'")).toBe('#FFFEFF');
    expect(findColorLiteral("backgroundColor: 'rgba(0,0,0,.5)'")).toBe('rgba(');
    expect(findColorLiteral('color: colors.ink')).toBeNull();
    expect(findColorLiteral('// was #FFFEFF')).toBeNull();
    expect(findColorLiteral("route: '/leads#top'")).toBeNull();
  });
});

describe('findHardcoded', () => {
  it('flags JSX text and visible props, allows catalog calls and i18n-ignore', () => {
    const src = `
export const A = () => (
  <View>
    <Text>Hello there</Text>
    <Pressable accessibilityLabel="Open" />
    <Text>{t('a.b')}</Text>
    <Text>{'Literal'}</Text>
    {/* i18n-ignore */}
    <Text>YAN</Text>
    <Text>{count}</Text>
  </View>
);`;
    const hits = findHardcoded(src);
    expect(hits.map((h) => h.text)).toEqual(['Hello there', 'Open', 'Literal']);
  });
});

describe('findConsole', () => {
  it('flags console calls, allows the word in a comment and similar names', () => {
    expect(findConsole('  console.log(token);')).toBe('console.log(');
    expect(findConsole('console.error(e)')).toBe('console.error(');
    expect(findConsole('// console.log(x) was here')).toBeNull();
    expect(findConsole('const consoleLike = 1;')).toBeNull();
    expect(findConsole('logger.log(x)')).toBeNull();
  });
});

describe('findUseMeOutsideGuard (M23-18)', () => {
  it('flags useMe in the component that renders RequireRoute', () => {
    const src = `export default function Route() {
  const role = useMe().role;
  return <RequireRoute path="/x"><Body role={role} /></RequireRoute>;
}`;
    expect(findUseMeOutsideGuard(src)).toEqual([{ line: 2 }]);
  });

  it('flags useMe next to RequireSession too', () => {
    const src = `export default function Route() {
  const staff = useMe().role !== 'client';
  return <RequireSession>{staff ? <A /> : <B />}</RequireSession>;
}`;
    expect(findUseMeOutsideGuard(src)).toHaveLength(1);
  });

  it('allows useMe in a component that the guard wraps', () => {
    const src = `export default function Route() {
  return <RequireRoute path="/x"><Body /></RequireRoute>;
}
function Body() {
  const role = useMe().role;
  return <Text>{role}</Text>;
}`;
    expect(findUseMeOutsideGuard(src)).toEqual([]);
  });

  it('allows a screen without a guard of its own', () => {
    expect(
      findUseMeOutsideGuard('function Sheet() { const me = useMe(); return <View />; }'),
    ).toEqual([]);
  });
});

describe('findFixedColors (M24 S1)', () => {
  it.each([
    "import { colors } from '../theme/theme.ts';",
    "import { colors as c, space } from '../../theme/theme.ts';",
    "import { space, themes } from '../theme/theme.ts';",
    "import { darkRoles } from '../theme/tokens.generated.ts';",
    "import { lightRoles, gradients } from '../../theme/tokens.generated.ts';",
    "import { palette } from '../theme/tokens.generated.ts';",
    "import * as theme from '../theme/theme.ts';",
    "export { colors } from '../theme/theme.ts';",
    "export * from '../theme/theme.ts';",
  ])('refuses %s', (line) => {
    expect(findFixedColors(line)).toHaveLength(1);
  });

  it.each([
    "import { radius, space, type Colors } from '../theme/theme.ts';",
    "import { themed, useTheme } from '../theme/theme-context.tsx';",
    "import { gradients, logoRules } from '../theme/tokens.generated.ts';",
    "import { colors } from './palette-of-something-else.ts';",
    "// import { colors } from '../theme/theme.ts';",
  ])('allows %s', (line) => {
    expect(findFixedColors(line)).toEqual([]);
  });
});
