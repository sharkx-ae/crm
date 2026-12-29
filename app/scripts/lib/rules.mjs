// The M0d rules a linter cannot see: logical (RTL-safe) styles, no hex outside the theme, no hard-coded strings.
import ts from 'typescript';

const PHYSICAL = [
  [
    /\b(?:margin|padding)(?:Left|Right)\b/,
    'use marginStart / marginEnd / paddingStart / paddingEnd',
  ],
  [/\bborder(?:Left|Right)(?:Width|Color)?\b/, 'use borderStart* / borderEnd*'],
  [/\bborder(?:Top|Bottom)(?:Left|Right)Radius\b/, 'use borderTopStartRadius etc.'],
  [/(?<![\w.])(?:left|right)\s*:/, 'use start / end'],
  [
    /textAlign\s*:\s*['"](?:left|right)['"]/,
    "use textAlign: 'auto' or 'center' (the system follows the writing direction)",
  ],
  [/flexDirection\s*:\s*['"]row-reverse['"]/, 'row follows the writing direction by itself'],
];

/** Physical-direction style props on one line: `[{ match, why }]`. */
export function findPhysical(line) {
  const code = line.replace(/\/\/.*$/, '');
  const hits = [];
  for (const [re, why] of PHYSICAL) {
    const m = re.exec(code);
    if (m) hits.push({ match: m[0], why });
  }
  return hits;
}

const HEX = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;

/** A colour literal on one line (the theme and the generated tokens are the only places for them). */
export function findColorLiteral(line) {
  const code = line.replace(/\/\/.*$/, '');
  const m = HEX.exec(code);
  return m ? m[0] : null;
}

const ATTRS = new Set([
  'accessibilityLabel',
  'accessibilityHint',
  'placeholder',
  'title',
  'label',
  'alt',
]);
const HAS_LETTER = /\p{L}/u;
const literalText = (node) =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null;

/** Hard-coded UI strings in one .tsx source: `[{ line, text, kind }]`. `i18n-ignore` on the line or the one above skips it. */
export function findHardcoded(source, fileName = 'file.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split('\n');
  const ignored = (line) =>
    lines[line - 1]?.includes('i18n-ignore') || lines[line - 2]?.includes('i18n-ignore');
  const hits = [];
  const report = (pos, text, kind) => {
    const line = sf.getLineAndCharacterOfPosition(pos).line + 1;
    if (!ignored(line)) hits.push({ line, text: text.trim().replace(/\s+/g, ' '), kind });
  };
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      if (HAS_LETTER.test(node.text)) report(node.pos + node.text.search(/\S/), node.text, 'text');
    } else if (ts.isJsxAttribute(node) && ATTRS.has(node.name.getText(sf)) && node.initializer) {
      const init = node.initializer;
      const text =
        literalText(init) ??
        (ts.isJsxExpression(init) && init.expression ? literalText(init.expression) : null);
      if (text !== null && HAS_LETTER.test(text)) report(init.getStart(sf), text, 'attribute');
    } else if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      const text = literalText(node.expression);
      if (text !== null && HAS_LETTER.test(text)) report(node.getStart(sf), text, 'text');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** `console.log(` and friends on one line (comments ignored). */
export function findConsole(line) {
  const code = line.replace(/\/\/.*$/, '');
  const m = /\bconsole\.(log|info|warn|error|debug|trace|dir)\s*\(/.exec(code);
  return m ? m[0] : null;
}

const GUARDS = new Set(['RequireRoute', 'RequireSession']);

/**
 * `useMe()` called in the same component that renders `<RequireRoute>` or `<RequireSession>`: the role is then read before
 * the session is checked, and `useMe` throws when the session has ended, so the screen crashes instead of going to sign-in
 * (M23-18). The role must be read in a component inside the guard. Returns `[{ line, name }]`.
 */
export function findUseMeOutsideGuard(source) {
  const sf = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits = [];
  const isFn = (n) =>
    ts.isFunctionDeclaration(n) ||
    ts.isFunctionExpression(n) ||
    ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n);
  const check = (fn) => {
    let useMe = null;
    let guarded = false;
    const walk = (n) => {
      if (n !== fn && isFn(n)) return; // a nested component is another component
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'useMe'
      ) {
        useMe ??= n;
      }
      if (
        (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) &&
        GUARDS.has(n.tagName.getText(sf))
      ) {
        guarded = true;
      }
      ts.forEachChild(n, walk);
    };
    walk(fn);
    if (useMe && guarded) {
      hits.push({ line: sf.getLineAndCharacterOfPosition(useMe.getStart(sf)).line + 1 });
    }
  };
  const visit = (n) => {
    if (isFn(n)) check(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

// What holds the colours of one theme, or of none: a component takes them from useTheme() or themed() (M24 S1).
const FIXED_COLORS = new Set([
  'colors',
  'themes',
  'darkRoles',
  'lightRoles',
  'palette',
  'chartTheme',
]);
const THEME_MODULE = /(^|\/)theme\/(theme|tokens\.generated)(\.ts)?$/;

/** Fixed colour imports in one source, `[{ line, name }]`: named, `* as`, or passed on with `export … from`. */
export function findFixedColors(source, fileName = 'file.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits = [];
  const report = (node, name) =>
    hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, name });
  const from = (node) =>
    node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text
      : '';
  for (const node of sf.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    if (!THEME_MODULE.test(from(node))) continue;
    const bound = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : node.exportClause;
    if (ts.isExportDeclaration(node) && !bound) {
      report(node, '*');
    } else if (bound && (ts.isNamedImports(bound) || ts.isNamedExports(bound))) {
      for (const el of bound.elements) {
        const name = (el.propertyName ?? el.name).text;
        if (FIXED_COLORS.has(name)) report(el, name);
      }
    } else if (bound) {
      report(node, '*');
    }
  }
  return hits;
}

// ---- M21 S1: nothing demo comes back into the app that goes to the stores.

/** The words of M21 S1's search. "mockup" is the drawing the screens follow, not a mock; "demographic" is a real word. */
const DEMO_WORDS =
  /dev.?login|dev.?bypass|devSignIn|__DEV__|states-?demo|sheet-?demo|demo(?!graph)|mock(?!up)|fixture|localhost|10\.0\.2\.2|127\.0\.0\.1|REPLACE-WITH|TODO|FIXME/gi;

/** A word that stays, in one file, and why. A new line here is a decision: say why. */
export const DEMO_ALLOWED = [
  // Plain http is allowed only while developing: a release build must use https.
  { file: 'src/lib/env.ts', word: '__DEV__' },
  // Screenshots stay possible in a development build and are blocked in a release.
  { file: 'src/lib/privacy/use-app-shield.ts', word: '__DEV__' },
  // A real value of the api's integration mode (the web shows the same release state).
  { file: 'src/contracts/common.ts', word: 'fixture' },
  { file: 'messages/en/integrations.json', word: 'fixture' },
];

/** Test code: never part of a build, so it is not searched, and nothing outside it may import it. */
export function isTestCode(path) {
  return (
    /\.test\.(tsx?|mjs)$/.test(path) ||
    path.startsWith('src/lib/testing/') ||
    path === 'src/lib/reports/fixture.ts'
  );
}

// The path a file imports: `from '…'`, `import '…'`, `import('…')`, `require('…')`.
const IMPORTED = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
const TEST_PATH = /(?:^|\/)testing\/|(?:^|\/)fixture(?:\.tsx?)?$|\.test(?:\.tsx?)?$/;

/**
 * Demo words and imports of test code in one file of the app (`path` from app/, with forward slashes):
 * `[{ line, text }]`.
 */
export function findDemo(source, path) {
  if (isTestCode(path)) return [];
  const hits = [];
  source.split('\n').forEach((text, i) => {
    for (const [word] of text.matchAll(DEMO_WORDS)) {
      const allowed = DEMO_ALLOWED.some(
        (a) => a.file === path && a.word.toLowerCase() === word.toLowerCase(),
      );
      if (!allowed) hits.push({ line: i + 1, text: `"${word}"` });
    }
    for (const [, from] of text.matchAll(IMPORTED))
      if (TEST_PATH.test(from)) hits.push({ line: i + 1, text: `import of test code "${from}"` });
  });
  return hits;
}

/** Problems of eas.json: a placeholder anywhere, or plain http in a build that leaves a developer's machine. */
export function findEasProblems(source) {
  const problems = [];
  if (source.includes('REPLACE-WITH')) problems.push('a REPLACE-WITH placeholder is left');
  const builds = JSON.parse(source).build ?? {};
  if (!builds.production) problems.push('there is no production profile');
  const envOf = (name, seen = new Set()) => {
    const profile = builds[name];
    if (!profile || seen.has(name)) return {};
    seen.add(name);
    return { ...(profile.extends ? envOf(profile.extends, seen) : {}), ...profile.env };
  };
  for (const name of ['preview', 'production']) {
    for (const [key, value] of Object.entries(envOf(name))) {
      if (/^\s*http:\/\//i.test(String(value)))
        problems.push(`profile ${name}: ${key} is an http:// address`);
    }
  }
  return problems;
}
