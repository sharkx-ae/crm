// The values an SVG may hand to react-native-svg (M24 S7). Its native side throws on a value it cannot read ("auto" for
// a width, a path that stops half way), and that ends the app. So every value is checked here first: a bad one is left
// out, and a bad shape refuses the whole icon.

const NUM = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
const NUMBER = new RegExp(`^${NUM}$`);
const LENGTH = new RegExp(`^${NUM}(?:px|em|ex|pt|pc|mm|cm|in|%)?$`);
// A number too big for the phone's float is an error there.
const BIGGEST = 1e30;

const fits = (s: string) => Math.abs(Number.parseFloat(s)) < BIGGEST;
export const isNumber = (s: string) => NUMBER.test(s) && fits(s);
export const isLength = (s: string) => LENGTH.test(s) && fits(s);
const parts = (s: string) => s.trim().split(/[\s,]+/);

export const length = (v: string): string | null => (isLength(v.trim()) ? v.trim() : null);

export function lengthList(v: string): string | null {
  const list = parts(v);
  return list.every(isLength) ? list.join(' ') : null;
}

/** A number or a percentage. */
export const opacity = (v: string): string | null => {
  const s = v.trim();
  return isNumber(s.endsWith('%') ? s.slice(0, -1) : s) ? s : null;
};

export const oneOf =
  (...words: string[]) =>
  (v: string): string | null =>
    words.includes(v.trim()) ? v.trim() : null;

export function viewBox(v: string): string | null {
  const list = parts(v);
  const [, , w, h] = list.map(Number);
  return list.length === 4 && list.every(isNumber) && (w ?? 0) > 0 && (h ?? 0) > 0
    ? list.join(' ')
    : null;
}

export const aspectRatio = (v: string): string | null =>
  /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?: (?:meet|slice))?$/.test(v.trim())
    ? v.trim()
    : null;

const ARGS: Record<string, readonly number[]> = {
  matrix: [6],
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
};

export function transform(v: string): string | null {
  const one = /\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)[\s,]*/y;
  const s = v.trim();
  while (one.lastIndex < s.length) {
    const m = one.exec(s);
    if (!m) return null;
    const args = parts(m[2] ?? '');
    if (!ARGS[m[1] ?? '']?.includes(args.length) || !args.every(isNumber)) return null;
  }
  return s === '' ? null : s;
}

/** A colour as CSS writes it. An unknown word only paints nothing, it does not fail. */
export const color = (v: string): string | null => {
  const s = v.trim();
  return /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(s) ||
    /^[a-z]+$/i.test(s) ||
    /^(?:rgb|hsl)a?\([\d.,%\s/+-]*\)$/i.test(s)
    ? s
    : null;
};

export const ID = /^[^\s"'()<>#\\;{}]+$/;

/** `url(#id)`, with the colour to use when the id is not there. */
export function reference(v: string): { id: string; rest: string } | null {
  const m = /^url\(\s*(['"]?)#([^\s"'()<>#\\;{}]+)\1\s*\)(.*)$/.exec(v.trim());
  return m ? { id: m[2] ?? '', rest: (m[3] ?? '').trim() } : null;
}

const POINTS_PER = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 } as const;

/**
 * Path data that the Android reader takes without throwing: the same grammar as react-native-svg's PathParser.java.
 * A browser draws a path up to its first mistake; here such a path refuses the icon.
 */
export function isPath(d: string): boolean {
  const space = /[ \t\r\n\f]*/y;
  const number = new RegExp(NUM, 'y');
  let i = 0;
  let command = '';
  const skip = () => {
    space.lastIndex = i;
    space.exec(d);
    i = space.lastIndex;
  };
  const comma = () => {
    if (d[i] === ',') i += 1;
  };
  skip();
  while (i < d.length) {
    const char = d[i] as string;
    if (/[MLHVCSQTAZ]/i.test(char)) {
      if (command === '' && char !== 'M' && char !== 'm') return false;
      command = char;
      i += 1;
    } else if (command === '' || command === 'Z' || command === 'z') {
      return false;
    }
    const kind = command.toUpperCase() as keyof typeof POINTS_PER;
    for (let n = 0; n < POINTS_PER[kind]; n += 1) {
      skip();
      if (kind === 'A' && (n === 3 || n === 4)) {
        if (d[i] !== '0' && d[i] !== '1') return false;
        i += 1;
        // Android takes a comma only right after a flag: "1 ," is an error there.
        comma();
      } else {
        number.lastIndex = i;
        const m = number.exec(d);
        if (!m || !fits(m[0])) return false;
        i = number.lastIndex;
        skip();
        comma();
      }
    }
    skip();
  }
  return true;
}

/** The points of a polygon: pairs of numbers, written with one space each. */
export function points(v: string): string | null {
  const list = v
    .trim()
    .replace(/(\d|\.)-/g, '$1 -')
    .split(/[\s,]+/);
  return list.length % 2 === 0 && list.every(isNumber) ? list.join(' ') : null;
}
