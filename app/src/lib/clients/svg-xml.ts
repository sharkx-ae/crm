// A small strict XML reader for a client's SVG icon (M24 S7). What the app cannot read exactly is refused (null), so
// the check in svg.ts and the renderer can never read a file two ways: the renderer only gets what svg.ts writes anew.
// DOCTYPE, entity declarations, processing instructions and numbered entities are refused.

export type SvgNode = {
  tag: string;
  attrs: Map<string, string>;
  children: (SvgNode | string)[];
};

const MAX_NODES = 3000;
const MAX_DEPTH = 64;
const NAME = /[A-Za-z_][\w.:-]*/y;
const SPACE = /[ \t\r\n\f]*/y;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s: string): string | null {
  let bad = false;
  const out = s.replace(/&(?:(amp|lt|gt|quot|apos);)?/g, (_, name: string | undefined) => {
    if (name === undefined) bad = true;
    return name === undefined ? '' : (ENTITIES[name] ?? '');
  });
  return bad ? null : out;
}

export function parseXml(source: string): SvgNode | null {
  const s = source.replace(/^\uFEFF/, '');
  const open: SvgNode[] = [];
  let root: SvgNode | null = null;
  let nodes = 0;
  let i = 0;

  const match = (re: RegExp): string | null => {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return null;
    i = re.lastIndex;
    return m[0];
  };
  /** Moves past `end`; null when it never comes. */
  const until = (end: string): string | null => {
    const at = s.indexOf(end, i);
    if (at < 0) return null;
    const text = s.slice(i, at);
    i = at + end.length;
    return text;
  };

  while (i < s.length) {
    const parent = open[open.length - 1];
    if (s[i] !== '<') {
      const next = s.indexOf('<', i);
      const raw = s.slice(i, next < 0 ? s.length : next);
      i += raw.length;
      if (!parent) {
        if (raw.trim() !== '') return null;
        continue;
      }
      const text = decode(raw);
      if (text === null) return null;
      parent.children.push(text);
    } else if (s.startsWith('<!--', i)) {
      i += 4;
      if (until('-->') === null) return null;
    } else if (s.startsWith('<![CDATA[', i)) {
      i += 9;
      const text = until(']]>');
      if (text === null || !parent) return null;
      parent.children.push(text);
    } else if (s.startsWith('<?', i)) {
      // Only the XML declaration, before the root element. A style sheet instruction would load a file.
      if (root || !/^<\?xml[ \t\r\n?]/.test(s.slice(i, i + 6)) || until('?>') === null) return null;
    } else if (s.startsWith('<!', i)) {
      return null; // DOCTYPE, ENTITY
    } else if (s.startsWith('</', i)) {
      i += 2;
      const name = match(NAME);
      match(SPACE);
      if (!parent || name !== parent.tag || s[i] !== '>') return null;
      i += 1;
      open.pop();
    } else {
      i += 1;
      const tag = match(NAME);
      if (tag === null || (root && !parent)) return null;
      const node: SvgNode = { tag, attrs: new Map(), children: [] };
      nodes += 1;
      if (nodes > MAX_NODES || open.length >= MAX_DEPTH) return null;
      for (;;) {
        const gap = match(SPACE);
        if (s[i] === '>' || s.startsWith('/>', i)) break;
        const name = gap ? match(NAME) : null;
        if (name === null || node.attrs.has(name)) return null;
        match(SPACE);
        if (s[i] !== '=') return null;
        i += 1;
        match(SPACE);
        const quote = s[i];
        if (quote !== '"' && quote !== "'") return null;
        i += 1;
        const raw = until(quote);
        const value = raw === null || raw.includes('<') ? null : decode(raw);
        if (value === null) return null;
        node.attrs.set(name, value);
      }
      const selfClosed = s[i] === '/';
      i += selfClosed ? 2 : 1;
      if (parent) parent.children.push(node);
      else root = node;
      if (!selfClosed) open.push(node);
    }
  }
  return open.length === 0 ? root : null;
}
