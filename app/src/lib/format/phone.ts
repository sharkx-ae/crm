// A number as the web writes it (M24 S6): the api writes lead and contact numbers with libphonenumber's international
// format ("+971 50 000 0200"), but the WhatsApp numbers come as E.164 only and the app has no such library. So the
// countries the agency works with are grouped here the same way; any other number stays as it came, never guessed.

/** [the national number starts like this, the sizes of its groups]. The first rule that fits the digits and length wins. */
type Rule = [start: RegExp, groups: number[]];

// Indian landlines share the first digits 6 to 8 with mobiles and are grouped another way, so these starts (the area
// codes, taken wide) are left as they came; the rest of 6 to 8 are mobiles, in fives like 9.
const IN_MOBILE =
  /^(?!6(?:1[12358]|2[12457-9]|3[1-5]|4[1235-7]|5[1-9]|6[1-578]|7[1-689]|8[0-6])|7(?:1|3[12349]|5[1259]|6[0-5]|70|88|9[1-5])|8(?:0[2-467]|16|2[014]|3[126]|6[136]|7[078]|8[34]|91))[6-8]/;

const COUNTRIES: Record<string, Rule[]> = {
  '1': [[/^[2-9]/, [3, 3, 4]]],
  '20': [
    [/^1[0-2]/, [2, 8]],
    [/^[23]/, [1, 8]],
  ],
  '33': [[/^[1-79]/, [1, 2, 2, 2, 2]]],
  '44': [
    [/^(?:2|5|7(?:0|6(?!24)[02-9]))/, [2, 4, 4]],
    [/^7(?!624)/, [4, 6]],
  ],
  '91': [
    [/^9/, [5, 5]],
    [IN_MOBILE, [5, 5]],
  ],
  '92': [[/^3/, [3, 7]]],
  '212': [[/^[5-7]/, [1, 2, 2, 2, 2]]],
  '961': [
    [/^(?:[13-69]|7(?:[2-57]|62|8[0-6]|9[04-9])|8[02-9])/, [1, 3, 3]],
    [/^[78]/, [2, 3, 3]],
  ],
  '962': [
    [/^(?:[2356]|87)/, [1, 3, 4]],
    [/^7[789]/, [1, 4, 4]],
  ],
  '965': [
    [/^(?:[169]|2(?:[235]|4[1-35-9])|52)/, [4, 4]],
    [/^[245]/, [3, 5]],
  ],
  '966': [[/^[15]/, [2, 3, 4]]],
  '968': [
    [/^[79]/, [4, 4]],
    [/^2/, [2, 6]],
  ],
  '971': [
    [/^5/, [2, 3, 4]],
    [/^60/, [3, 5]],
    [/^(?:[236]|[479][2-8])/, [1, 3, 4]],
  ],
  '973': [[/^(?:[13679]|8[02-4679])/, [4, 4]]],
  '974': [
    [/^[3-7]/, [4, 4]],
    [/^(?:2[136]|8)/, [3, 4]],
  ],
};

export function formatPhone(e164: string): string {
  const digits = /^\+(\d{8,15})$/.exec(e164)?.[1];
  if (!digits) return e164;
  for (const [code, rules] of Object.entries(COUNTRIES)) {
    if (!digits.startsWith(code)) continue;
    const national = digits.slice(code.length);
    const rule = rules.find(
      ([start, groups]) =>
        start.test(national) && groups.reduce((a, b) => a + b, 0) === national.length,
    );
    if (!rule) return e164;
    let at = 0;
    const parts = rule[1].map((size) => {
      const part = national.slice(at, at + size);
      at += size;
      return part;
    });
    return `+${code} ${parts.join(' ')}`;
  }
  return e164;
}

/** The number as a screen shows it: grouped, and left to right also inside right-to-left text. */
export const shownPhone = (e164: string): string => `\u2066${formatPhone(e164)}\u2069`;
