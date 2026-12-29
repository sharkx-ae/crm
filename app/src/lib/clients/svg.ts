import {
  aspectRatio,
  color,
  ID,
  isPath,
  length,
  lengthList,
  oneOf,
  opacity,
  points,
  reference,
  transform,
  viewBox,
} from './svg-values.ts';
import { parseXml, type SvgNode } from './svg-xml.ts';

// A client's SVG icon before react-native-svg gets it (M24 S7). The file comes from the client's website and is not
// ours. Two steps: refuse a file with a script or with anything from outside, then write a new SVG that holds only
// known elements and checked values. Any doubt gives null, and the initials are shown.

// Elements that run or load something. Their file is refused, wherever they stand.
const FORBIDDEN = new Set(
  'script foreignobject iframe embed object link meta handler listener audio video canvas body html feimage'.split(
    ' ',
  ),
);
const RASTER = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z\d+/=\s]*$/i;
const localName = (name: string) => name.slice(name.lastIndexOf(':') + 1).toLowerCase();

/** A style or a value that reaches outside the file. */
function reachesOut(value: string): boolean {
  if (/@import|javascript:|vbscript:|expression\s*\(/i.test(value)) return true;
  for (const m of value.matchAll(/url\s*\(/gi)) {
    const from = m.index + m[0].length;
    if (!/^\s*['"]?#/.test(value.slice(from, from + 8))) return true;
  }
  return false;
}

const textOf = (node: SvgNode) => node.children.filter((c) => typeof c === 'string').join('');
const elements = (node: SvgNode) =>
  node.children.filter((c): c is SvgNode => typeof c !== 'string');

function isSelfContained(node: SvgNode): boolean {
  const tag = localName(node.tag);
  if (FORBIDDEN.has(tag)) return false;
  for (const [name, value] of node.attrs) {
    const local = localName(name);
    if (local.startsWith('on') || name.toLowerCase() === 'xml:base') return false;
    if (local === 'href') {
      const v = value.trim();
      if (!v.startsWith('#') && !(tag === 'image' && RASTER.test(v))) return false;
    }
    if (reachesOut(value) || (local === 'style' && value.includes('\\'))) return false;
  }
  if (tag === 'style') {
    const css = textOf(node);
    // A backslash can spell "url" in a way the check above does not see.
    if (css.includes('\\') || reachesOut(css)) return false;
  }
  return elements(node).every(isSelfContained);
}

// ---------- style sheets ----------

type Declarations = [string, string][];
type Rule = { tag: string; ids: string[]; classes: string[]; weight: number; set: Declarations };
const MAX_RULES = 1000;

function declarations(css: string): Declarations {
  const out: Declarations = [];
  for (const part of css.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    const value = part.slice(colon + 1).replace(/!\s*important/i, '');
    out.push([part.slice(0, colon).trim().toLowerCase(), value.trim()]);
  }
  return out;
}

/**
 * The plain rules of a style sheet: by element, class and id. Other selectors and every @ block are passed over (the
 * icon stands on a light square, so a block for a dark screen is not wanted).
 */
function rulesOf(sheet: string): Rule[] | null {
  let css = '';
  for (let from = 0; ; ) {
    const start = sheet.indexOf('/*', from);
    css += sheet.slice(from, start < 0 ? sheet.length : start);
    const end = start < 0 ? -1 : sheet.indexOf('*/', start + 2);
    if (end < 0) break;
    from = end + 2;
  }
  const rules: Rule[] = [];
  let depth = 0;
  let head = '';
  let body = '';
  for (const char of css) {
    if (char === '{') {
      depth += 1;
      if (depth === 1) continue;
    } else if (char === '}') {
      depth -= 1;
      if (depth < 0) return null;
      if (depth === 0) {
        if (!head.trim().startsWith('@')) {
          const set = declarations(body);
          for (const selector of head.split(',')) {
            const m = /^(\*|[A-Za-z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(selector.trim());
            if (!m?.[0]) continue;
            const names = (m[2] ?? '').match(/[.#][\w-]+/g) ?? [];
            const ids = names.filter((n) => n.startsWith('#')).map((n) => n.slice(1));
            const classes = names.filter((n) => n.startsWith('.')).map((n) => n.slice(1));
            const tag = m[1] === '*' ? '' : (m[1] ?? '');
            const weight = ids.length * 10000 + classes.length * 100 + (tag ? 1 : 0);
            rules.push({ tag, ids, classes, weight, set });
          }
          if (rules.length > MAX_RULES) return null;
        }
        head = '';
        body = '';
        continue;
      }
    }
    if (depth > 0) body += char;
    else if (char === ';') head = '';
    else head += char;
  }
  return rules.sort((a, b) => a.weight - b.weight); // stable: the later of two equal rules wins
}

// ---------- the clean copy ----------

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const GRADIENTS = new Set(['linearGradient', 'radialGradient']);
// Definitions are not drawn where they stand.
const DEFINITIONS = new Set([...GRADIENTS, 'defs', 'clipPath', 'mask', 'pattern', 'symbol']);
const KEPT = new Set([...SHAPES, ...DEFINITIONS, 'g', 'text', 'tspan', 'stop', 'use', 'image']);
// Not `use`: one that is itself left out would leave the other pointing at nothing, which ends the Android renderer.
const USABLE = new Set([...SHAPES, 'g', 'symbol', 'text', 'image']);
// All a clipPath may hold. Android asks each child for its outline, and ends on one that has none (defs, gradients).
const CLIPPING = new Set([...SHAPES, 'g', 'use', 'text', 'tspan']);

type Check = (value: string) => string | null;
const units = oneOf('userSpaceOnUse', 'objectBoundingBox');
const paint: Check = (v) => {
  const to = reference(v);
  if (!to) return color(v);
  const rest = to.rest && (color(to.rest) ?? '');
  return rest ? `url(#${to.id}) ${rest}` : `url(#${to.id})`;
};
const target: Check = (v) => {
  const to = reference(v);
  return to ? `url(#${to.id})` : null;
};

/** What a style sheet, a style and an attribute may set. */
const STYLES = new Map<string, Check>(
  Object.entries<Check>({
    fill: paint,
    stroke: paint,
    color,
    'stop-color': color,
    opacity,
    'fill-opacity': opacity,
    'stroke-opacity': opacity,
    'stop-opacity': opacity,
    'stroke-miterlimit': opacity,
    'stroke-width': length,
    'stroke-dashoffset': length,
    'stroke-dasharray': (v) => (v.trim() === 'none' ? 'none' : lengthList(v)),
    'fill-rule': oneOf('nonzero', 'evenodd'),
    'clip-rule': oneOf('nonzero', 'evenodd'),
    'stroke-linecap': oneOf('butt', 'round', 'square'),
    'stroke-linejoin': oneOf('miter', 'round', 'bevel'),
    'clip-path': target,
    mask: target,
    'mask-type': oneOf('alpha', 'luminance'), // Figma writes its masks as alpha
    display: oneOf('none'),
    visibility: oneOf('hidden', 'collapse', 'visible'),
    'font-size': length,
    // A name, never a number: the renderer's reader would turn a number into one.
    'font-family': (v) =>
      /^[^;{}()<>\\]{1,100}$/.test(v) && Number.isNaN(Number(v)) ? v.trim() : null,
    'font-weight': oneOf(
      'normal',
      'bold',
      'bolder',
      'lighter',
      ...'123456789'.split('').map((n) => `${n}00`),
    ),
    'font-style': oneOf('normal', 'italic', 'oblique'),
    'text-anchor': oneOf('start', 'middle', 'end'),
    'letter-spacing': length,
  }),
);

/** What only an attribute may set. */
const ATTRIBUTES = new Map<string, Check>(
  Object.entries<Check>({
    ...Object.fromEntries(
      'x y x1 y1 x2 y2 cx cy r rx ry fx fy fr width height dx dy'
        .split(' ')
        .map((n) => [n, length]),
    ),
    offset: opacity,
    transform,
    gradientTransform: transform,
    patternTransform: transform,
    gradientUnits: units,
    patternUnits: units,
    patternContentUnits: units,
    maskUnits: units,
    maskContentUnits: units,
    clipPathUnits: units,
    spreadMethod: oneOf('pad', 'reflect', 'repeat'),
    viewBox,
    preserveAspectRatio: aspectRatio,
    points,
  }),
);

type Look = { color: string };

/** A tspan belongs in a text and a stop in a gradient; neither of the two holds anything else. */
function mayHold(parent: string, child: string): boolean {
  const tag = child.startsWith('svg:') ? child.slice(4) : child;
  if (parent === 'text' || parent === 'tspan') return tag === 'tspan';
  if (GRADIENTS.has(parent)) return tag === 'stop';
  return tag !== 'tspan' && tag !== 'stop';
}

/** The clean copy of one element. null: left out. false: the whole icon is refused. */
function clean(
  node: SvgNode,
  rules: Rule[],
  look: Look,
  ids: Set<string>,
  root = false,
  clipping = false,
): SvgNode | null | false {
  let tag = node.tag.startsWith('svg:') ? node.tag.slice(4) : node.tag;
  if (tag === 'switch') tag = 'g';
  if (root) tag = 'svg'; // also from <s:svg>
  // An <svg> inside the <svg> has its own coordinates: drawing it as a group would be wrong.
  if (tag === 'svg' && !root) return false;
  if (!root && !KEPT.has(tag)) return null; // title, metadata, style, filter, an editor's own elements
  if (clipping && !CLIPPING.has(tag)) return null;

  const style = new Map<string, string>();
  const attrs = new Map<string, string>();
  for (const [name, value] of node.attrs) {
    if (STYLES.has(name)) style.set(name, value);
  }
  const classes = (node.attrs.get('class') ?? '').split(/\s+/);
  const own = node.attrs.get('id') ?? '';
  for (const rule of rules) {
    if (rule.tag && rule.tag !== tag) continue;
    if (!rule.ids.every((id) => id === own) || !rule.classes.every((c) => classes.includes(c)))
      continue;
    for (const [name, value] of rule.set) if (STYLES.has(name)) style.set(name, value);
  }
  for (const [name, value] of declarations(node.attrs.get('style') ?? '')) {
    if (STYLES.has(name)) style.set(name, value);
  }

  for (const [name, value] of style) {
    const checked = STYLES.get(name)?.(value) ?? null;
    if (checked !== null && checked !== 'inherit') style.set(name, checked);
    else style.delete(name);
  }
  const here = { color: style.get('color') ?? look.color };
  style.delete('color');
  for (const [name, value] of style) {
    if (value.toLowerCase() === 'currentcolor') style.set(name, here.color);
  }

  if (style.get('display') === 'none' || /hidden|collapse/.test(style.get('visibility') ?? '')) {
    // Not drawn. A hidden group may still hold the gradients of other shapes.
    if (tag === 'g' && !clipping) tag = 'defs';
    else if (!DEFINITIONS.has(tag)) return null;
  }
  style.delete('display');
  style.delete('visibility');

  const isText = tag === 'text' || tag === 'tspan';
  for (const [name, value] of node.attrs) {
    if (root && name !== 'viewBox' && name !== 'preserveAspectRatio') continue;
    const check = isText && /^(?:x|y|dx|dy)$/.test(name) ? lengthList : ATTRIBUTES.get(name);
    const checked = check?.(value) ?? null;
    if (checked !== null) attrs.set(name, checked);
    // A shape whose points cannot be read would be drawn wrong or not at all.
    else if (name === 'points') return false;
  }
  if (tag === 'path') {
    const d = node.attrs.get('d')?.trim() ?? '';
    if (d === '' || d === 'none') return null;
    if (!isPath(d)) return false;
    attrs.set('d', d);
  }
  if ((tag === 'polygon' || tag === 'polyline') && !attrs.has('points')) return null;
  const href = (node.attrs.get('href') ?? node.attrs.get('xlink:href'))?.trim();
  if (href !== undefined && (tag === 'use' || tag === 'image' || GRADIENTS.has(tag))) {
    attrs.set('href', tag === 'image' ? href.replace(/\s+/g, '') : href);
  } else if (tag === 'image') {
    return null;
  }
  if (own && ID.test(own) && !ids.has(own)) {
    ids.add(own);
    attrs.set('id', own);
  }
  for (const [name, value] of style) attrs.set(name, value);

  const children: (SvgNode | string)[] = [];
  for (const child of node.children) {
    if (typeof child === 'string') {
      const text = isText ? child.replace(/\s+/g, ' ').replace(/</g, '') : '';
      if (text.trim()) children.push(text);
      continue;
    }
    if (!mayHold(tag, child.tag)) continue;
    const next = clean(child, rules, here, ids, false, clipping || tag === 'clipPath');
    if (next === false) return false;
    if (next) children.push(next);
  }
  return { tag, attrs, children };
}

// ---------- references ----------

const byId = (node: SvgNode, out = new Map<string, SvgNode>()) => {
  const id = node.attrs.get('id');
  if (id) out.set(id, node);
  for (const child of elements(node)) byId(child, out);
  return out;
};

const MAX_CHAIN = 16;

/** A gradient may take its stops and settings from another one. The phone's renderer does not, so they are copied. */
function inheritGradients(ids: Map<string, SvgNode>) {
  for (const node of ids.values()) {
    if (!GRADIENTS.has(node.tag)) continue;
    let from = node.attrs.get('href');
    const seen = new Set<SvgNode>([node]);
    while (from && seen.size <= MAX_CHAIN) {
      const other = ids.get(from.slice(1));
      if (!other || !GRADIENTS.has(other.tag) || seen.has(other)) break;
      seen.add(other);
      for (const [name, value] of other.attrs) {
        if (name !== 'id' && name !== 'href' && !node.attrs.has(name)) node.attrs.set(name, value);
      }
      if (elements(node).length === 0) node.children = elements(other);
      from = other.attrs.get('href');
    }
  }
}

/** Points every reference at something that is there and of the right kind. */
function mend(node: SvgNode, ids: Map<string, SvgNode>) {
  for (const name of ['fill', 'stroke'] as const) {
    const to = reference(node.attrs.get(name) ?? '');
    if (!to) continue;
    const server = ids.get(to.id);
    const paints =
      server &&
      (server.tag === 'pattern' || (GRADIENTS.has(server.tag) && elements(server).length > 0));
    node.attrs.set(name, paints ? `url(#${to.id})` : to.rest || 'none');
  }
  for (const [name, tag] of [
    ['clip-path', 'clipPath'],
    ['mask', 'mask'],
  ] as const) {
    const to = reference(node.attrs.get(name) ?? '');
    if (to && ids.get(to.id)?.tag !== tag) node.attrs.delete(name);
  }
  if (GRADIENTS.has(node.tag)) node.attrs.delete('href');
  node.children = node.children.filter((child) => {
    if (typeof child === 'string') return true;
    if (child.tag !== 'use') return true;
    const to = ids.get(child.attrs.get('href')?.slice(1) ?? '');
    return to !== undefined && USABLE.has(to.tag);
  });
  for (const child of elements(node)) mend(child, ids);
}

const MAX_DRAWN = 5000;

/**
 * Follows every reference as the renderer would. A circle (a shape that uses itself) ends the phone's renderer, and a
 * few lines of nested <use> can ask for millions of shapes: both are refused.
 */
function isBounded(root: SvgNode, ids: Map<string, SvgNode>): boolean {
  type Paint = { fill: string; stroke: string };
  const inherited = new Map<SvgNode, Paint>();
  const note = (node: SvgNode, from: Paint) => {
    inherited.set(node, from);
    const next = {
      fill: node.attrs.get('fill') ?? from.fill,
      stroke: node.attrs.get('stroke') ?? from.stroke,
    };
    for (const child of elements(node)) note(child, next);
  };
  const none = { fill: '', stroke: '' };
  note(root, none);

  let drawn = 0;
  const chain = new Set<SvgNode>();
  const walk = (node: SvgNode, from: Paint): boolean => {
    drawn += 1;
    if (drawn > MAX_DRAWN) return false;
    const now = {
      fill: node.attrs.get('fill') ?? from.fill,
      stroke: node.attrs.get('stroke') ?? from.stroke,
    };
    const follow = (id: string | undefined, look?: Paint): boolean => {
      const to = id ? ids.get(id) : undefined;
      // A gradient draws nothing of its own.
      if (!to || GRADIENTS.has(to.tag)) return true;
      if (chain.has(to) || chain.size >= MAX_CHAIN) return false;
      chain.add(to);
      const ok = walk(to, look ?? inherited.get(to) ?? none);
      chain.delete(to);
      return ok;
    };
    if (node.tag !== 'stop' && !GRADIENTS.has(node.tag)) {
      for (const name of ['clip-path', 'mask']) {
        if (!follow(reference(node.attrs.get(name) ?? '')?.id)) return false;
      }
      if (!follow(reference(now.fill)?.id) || !follow(reference(now.stroke)?.id)) return false;
      if (node.tag === 'use' && !follow(node.attrs.get('href')?.slice(1), now)) return false;
    }
    return elements(node).every((child) => walk(child, now));
  };
  return walk(root, none);
}

/** Something would be seen. An icon that draws nothing would be an empty square. */
function draws(node: SvgNode, fill: string, stroke: string): boolean {
  if (DEFINITIONS.has(node.tag) || Number(node.attrs.get('opacity') ?? 1) === 0) return false;
  const f = node.attrs.get('fill') ?? fill;
  const s = node.attrs.get('stroke') ?? stroke;
  const painted = f !== 'none' || s !== 'none';
  if (SHAPES.has(node.tag)) return painted;
  if (node.tag === 'use' || node.tag === 'image') return true;
  if ((node.tag === 'text' || node.tag === 'tspan') && textOf(node).trim()) return painted;
  return elements(node).some((child) => draws(child, f, s));
}

const write = (node: SvgNode): string => {
  const attrs = [...node.attrs].map(([name, value]) => ` ${name}="${value.replace(/"/g, "'")}"`);
  const inside = node.children.map((c) => (typeof c === 'string' ? c : write(c)));
  return `<${node.tag}${attrs.join('')}>${inside.join('')}</${node.tag}>`;
};

/** The size of the drawing from width and height, for a file without a viewBox. */
function boxFromSize(root: SvgNode): string | null {
  const size = (name: string) =>
    /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(root.attrs.get(name) ?? '')?.[1];
  const w = size('width');
  const h = size('height');
  return w && h ? viewBox(`0 0 ${w} ${h}`) : null;
}

/** The SVG to draw, or null to show the initials. */
export function safeSvg(source: string): string | null {
  const parsed = parseXml(source);
  if (!parsed || localName(parsed.tag) !== 'svg' || !isSelfContained(parsed)) return null;

  const sheets: string[] = [];
  const collect = (node: SvgNode) => {
    if (localName(node.tag) === 'style') sheets.push(textOf(node));
    for (const child of elements(node)) collect(child);
  };
  collect(parsed);
  const rules = rulesOf(sheets.join('\n'));
  if (!rules) return null;

  const root = clean(parsed, rules, { color: 'black' }, new Set(), true);
  if (!root) return null;
  // Without a box the phone would show only the top corner of a big drawing.
  const box = root.attrs.get('viewBox') ?? boxFromSize(parsed);
  if (!box) return null;
  root.attrs.set('viewBox', box);

  const ids = byId(root);
  inheritGradients(ids);
  mend(root, ids);
  if (!isBounded(root, ids) || !draws(root, 'black', 'none')) return null;
  return write(root);
}
