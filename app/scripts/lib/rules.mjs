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
